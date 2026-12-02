import express, { Router } from 'express';
import { Types } from 'mongoose';
import { getStripeClient, isStripeConfigured } from '../utils/stripe';
import { Contract } from '../models/contract.model';
import Stripe from 'stripe';
import ServiceOffer from '../models/serviceOffer.model';
import Appointment from '../models/appointment.model';
import Conversation from '../models/conversation.model';
import Message from '../models/message.model';
import PlatformEarning from '../models/platformEarning.model';
import ProcessedEvent from '../models/processedEvent.model';
import { calcServiceFee } from '../utils/calcServiceFee';
import { recordContractHistory } from '../utils/history';
import logger from '../utils/logger';

const r = Router();

async function publishSystem(conversationId: string, systemCode: string, payload?: any) {
  await Message.create({ conversationId, senderId: 'system', type: 'system', systemCode, payload, readBy: [] });
  await Conversation.findByIdAndUpdate(conversationId, { lastMessageAt: new Date() });
}

async function ensureContractConversation(contractId: string): Promise<string> {
  let conv = await Conversation.findOne({ kind: 'contract', refId: contractId });
  if (conv) return conv.id;
  const c = await Contract.findById(contractId).lean();
  if (!c) throw new Error('Contract not found');
  conv = await Conversation.create({ kind: 'contract', refId: contractId, participants: [String(c.landlord), String(c.tenant)], meta: { contractId, ownerId: String(c.landlord), tenantId: String(c.tenant) }, unread: {} });
  return conv.id;
}

/**
 * Confirma un pedido del marketplace solo si Stripe lo da por cobrado y el
 * importe y la moneda coinciden con los del pedido. La usan
 * `checkout.session.completed` y `checkout.session.async_payment_succeeded`.
 *
 * Con métodos diferidos (SEPA) `completed` llega con `payment_status:'unpaid'`:
 * avisar a la tienda entonces sería pedirle que envíe algo sin cobrar.
 */
async function confirmMarketplaceSession(session: Stripe.Checkout.Session) {
  const orderId = session.metadata?.marketplaceOrderId as string;
  const sessionId = session.id;

  if (session.payment_status !== 'paid') {
    logger.info(
      { sessionId, orderId, paymentStatus: session.payment_status },
      'Pago de marketplace aún no cobrado, se espera async_payment_*',
    );
    return;
  }

  if (!Types.ObjectId.isValid(orderId)) {
    logger.info({ sessionId, orderId }, 'Webhook de marketplace con un id de pedido no válido');
    return;
  }
  const { Order } = await import('../models/order.model');
  const { cents } = await import('../utils/marketplace');
  const order = await Order.findById(orderId).select('totalEur').lean();
  if (!order) {
    logger.info({ sessionId, orderId }, 'Webhook de marketplace sin pedido');
    return;
  }

  const expectedCents = cents(order.totalEur);
  const amountTotal = session.amount_total;
  const currency = session.currency;
  if (amountTotal !== expectedCents || (currency || '').toLowerCase() !== 'eur') {
    // Cobro real que no cuadra con el pedido: se deja en `pending_payment` (con
    // su stock reservado) para que alguien lo revise; puede tocar devolverlo.
    logger.error(
      { sessionId, orderId, amountTotal, expectedCents, currency },
      'Importe de Stripe no coincide con el pedido; no se confirma',
    );
    return;
  }

  // `fulfillPaidOrder` es idempotente porque Stripe reintenta y confirmar dos
  // veces mandaría dos avisos de envío.
  const { fulfillPaidOrder } = await import('../controllers/marketplace.controller');
  const paymentRef = (session.payment_intent as string) || session.id;
  const fulfilled = await fulfillPaidOrder(orderId, paymentRef);
  if (!fulfilled) {
    // No es un error: es el reintento de un pedido ya cobrado, o uno que
    // alguien canceló antes. Se registra para no confundirlo con un cobro
    // perdido si algún día falta un pedido.
    logger.info(
      { sessionId, orderId },
      'Webhook de marketplace sin efecto (pedido ya procesado o no pendiente)',
    );
  }
}

// Estados desde los que se permite llegar a cada destino.
const MARKETPLACE_REVERSE_FROM: Record<'refunded' | 'disputed' | 'paid', string[]> = {
  // Un reembolso total (o una disputa perdida) es cierto en cualquier estado
  // posterior al cobro.
  refunded: ['paid', 'disputed', 'shipped', 'delivered'],
  // La disputa solo bloquea lo que aún no se ha enviado.
  disputed: ['paid'],
  // Ganar la disputa solo desbloquea lo que la disputa bloqueó: nunca reabre
  // un pedido reembolsado ni toca uno enviado.
  paid: ['disputed'],
};

/**
 * Un pedido del marketplace reembolsado entero o disputado deja de poder
 * enviarse: se marca como `refunded` o `disputed` en nuestra BD (no se llama
 * a Stripe). Si la tienda gana la disputa, el pedido `disputed` vuelve a
 * `paid` y se puede enviar de nuevo. Si no casa ningún pedido, no hace nada.
 */
async function reverseMarketplaceOrder(
  paymentIntentId: string,
  newStatus: 'refunded' | 'disputed' | 'paid',
  eventId: string,
) {
  const { Order } = await import('../models/order.model');
  // El update condicional hace idempotente el reintento y no lleva transacción.
  const fromStatuses = MARKETPLACE_REVERSE_FROM[newStatus];
  const before = await Order.findOneAndUpdate(
    { paymentRef: paymentIntentId, status: { $in: fromStatuses } },
    { status: newStatus },
    { new: false },
  );
  if (!before) return; // no es un pedido, o ya estaba revertido o en otro estado
  // Sin comprador, correo ni dirección.
  logger.info(
    { eventId, orderId: String(before._id), from: before.status, to: newStatus },
    'Pedido del marketplace revertido por Stripe',
  );
  // Los errores no se capturan: suben al `try` del webhook (500 y reintento).
}

/**
 * Una donación reembolsada o disputada deja de dar Patitas: se marca la
 * donación y se retiran a la protectora las que recibió por ella, sin bajar
 * nunca su saldo de 0 (lo ya canjeado lo asume la plataforma).
 *
 * Si falla antes de descontar, se deja la donación como estaba y se relanza el
 * error: el webhook responde 500 y Stripe reintenta. Si lo único que falla es
 * el PatitaLog, el saldo ya está bien y reintentar descontaría dos veces, así
 * que solo se registra.
 */
async function reverseDonation(
  paymentIntentId: string,
  newStatus: 'refunded' | 'disputed',
  concept: string,
  eventId: string,
) {
  const { Donation } = await import('../models/donation.model');
  // Marcado condicional y atómico: si llegan reembolso y disputa del mismo
  // pago, solo el primero encuentra la donación `completed` y descuenta.
  const donation = await Donation.findOneAndUpdate(
    { paymentRef: paymentIntentId, status: 'completed' },
    { status: newStatus },
    { new: false },
  ).lean();
  if (!donation) return; // no es una donación o ya estaba revertida

  let removed = 0;
  let shelterId: string | undefined;
  const animalId = donation.animalId && Types.ObjectId.isValid(donation.animalId) ? donation.animalId : undefined;
  try {
    let n: number;
    if (donation.patitasGranted !== undefined && donation.patitasGranted !== null) {
      n = donation.patitasGranted;
      shelterId = donation.patitasShelterId;
    } else {
      // Donaciones de antes de guardar lo concedido: se recalcula.
      n = Math.round((donation.amount || 0) / 100);
      if (animalId) {
        const { Animal } = await import('../models/animal.model');
        const animal = await Animal.findById(animalId).select('shelter').lean();
        shelterId = animal?.shelter ? String(animal.shelter) : undefined;
      }
    }
    if (!(n > 0) || !shelterId || !Types.ObjectId.isValid(shelterId)) return;

    const { User } = await import('../models/user.model');
    const old = await User.findOneAndUpdate(
      { _id: shelterId },
      [{ $set: { patitas: { $max: [0, { $subtract: [{ $ifNull: ['$patitas', 0] }, n] }] } } }],
      { new: false },
    ).lean();
    removed = Math.min(n, Math.max(0, Number(old?.patitas) || 0));
  } catch (err) {
    await Donation.updateOne({ _id: donation._id, status: newStatus }, { status: 'completed' });
    throw err;
  }

  if (removed > 0) {
    try {
      const { PatitaLog } = await import('../models/patitaLog.model');
      const donorId = donation.userId && Types.ObjectId.isValid(String(donation.userId))
        ? String(donation.userId)
        : shelterId;
      await PatitaLog.create({
        shelterId,
        userId: donorId,
        animalId,
        amount: -removed,
        source: 'donation',
        concept,
      });
    } catch (err: any) {
      logger.error({ errName: err?.name, eventId, paymentIntentId, removed }, 'Patitas retiradas por donación revertida, pero no se pudo apuntar en el PatitaLog');
    }
  }
}

r.post('/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'] as string;
  const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  // El secreto es obligatorio en cualquier entorno salvo en los tests:
  // el VPS corre con NODE_ENV=development, así que no basta con mirar 'production'.
  if (!secret && process.env.NODE_ENV !== 'test') {
    logger.error('STRIPE_WEBHOOK_SECRET vacío: webhook rechazado');
    return res.status(500).json({ error: 'stripe_webhook_secret_missing' });
  }
  if (!isStripeConfigured()) {
    return res.status(503).json({ error: 'stripe_not_configured' });
  }
  const stripe = getStripeClient();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, secret);
  } catch (err: any) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // Idempotency: ensure each Stripe event is processed once (atomic upsert)
  try {
    const metadata = (event.data.object as any)?.metadata || {};
    const rawContractId = typeof metadata.contractId === 'string' ? metadata.contractId : undefined;
    const contractIdForEvent =
      rawContractId && Types.ObjectId.isValid(rawContractId)
        ? new Types.ObjectId(rawContractId)
        : new Types.ObjectId();
    const r = await ProcessedEvent.updateOne(
      { provider: 'stripe', eventId: event.id },
      {
        $setOnInsert: {
          provider: 'stripe',
          eventId: event.id,
          contractId: contractIdForEvent,
          receivedAt: new Date(),
        },
      },
      { upsert: true },
    );
    // If the document already existed, treat as duplicate and ack
    if ((r as any).upsertedCount === 0 && (r as any).matchedCount > 0) {
      return res.json({ received: true, duplicate: true });
    }
  } catch (err: any) {
    // For DB errors, surface 500 to allow Stripe to retry later
    logger.error({ err, eventId: event.id }, 'Error almacenando idempotencia de Stripe');
    return res.status(500).json({ error: 'idempotency_store_failed' });
  }

  // Si el procesado falla, se desmarca el evento y se responde 500: así el
  // reintento de Stripe lo procesa de verdad en vez de recibir `duplicate`.
  try {
    switch (event.type) {
      case 'payment_intent.succeeded': {
        const intent = event.data.object as Stripe.PaymentIntent;
        const contractId = intent.metadata?.contractId as string | undefined;
        const offerId = intent.metadata?.offerId as string | undefined;
        if (contractId) {
          await Contract.findByIdAndUpdate(contractId, { lastPaidAt: new Date(), paymentRef: intent.id });
        }
        if (offerId) {
          const offer = await ServiceOffer.findById(offerId);
          if (offer) {
            const fee = calcServiceFee(offer.amount);
            offer.status = 'confirmed';
            await offer.save();
            if (offer.appointmentId) {
              await Appointment.findByIdAndUpdate(offer.appointmentId, { status: 'confirmed' });
            }
            const conv = await Conversation.findById(offer.conversationId);
            if (conv) {
              await publishSystem(conv.id, 'PAYMENT_SUCCEEDED', { offerId });
              if (conv.meta?.contractId) {
                const contractConvId = await ensureContractConversation(conv.meta.contractId);
                await publishSystem(contractConvId, 'APPOINTMENT_CONFIRMED', { offerId });
              }
            }
            if (offer.appointmentId) {
              const appointment = await Appointment.findById(offer.appointmentId).lean();
              if (appointment) {
                let aConv = await Conversation.findOne({ kind: 'appointment', refId: offer.appointmentId });
                if (!aConv) {
                  aConv = await Conversation.create({ kind: 'appointment', refId: offer.appointmentId, participants: [appointment.proId, appointment.tenantId], meta: { appointmentId: offer.appointmentId, proUserId: appointment.proId, tenantId: appointment.tenantId, ownerId: appointment.ownerId, ticketId: appointment.ticketId }, unread: {} });
                }
                await publishSystem(aConv.id, 'APPOINTMENT_CONFIRMED', { offerId });
              }
            }
            await PlatformEarning.create({ kind: 'service', offerId, proId: offer.proId, serviceKey: offer.serviceKey, gross: fee.gross, fee: fee.fee, netToPro: fee.netToPro, currency: offer.currency, paymentRef: intent.id });
          }
        }
        break;
      }
      case 'payment_intent.payment_failed': {
        const intent = event.data.object as Stripe.PaymentIntent;
        const offerId = intent.metadata?.offerId as string | undefined;
        if (offerId) {
          const offer = await ServiceOffer.findById(offerId);
          if (offer) {
            await publishSystem(offer.conversationId, 'PAYMENT_FAILED', { offerId });
          }
        }
        break;
      }
      case 'payment_intent.processing': {
        const intent = event.data.object as Stripe.PaymentIntent;
        const offerId = intent.metadata?.offerId as string | undefined;
        if (offerId) {
          const offer = await ServiceOffer.findById(offerId);
          if (offer) {
            await publishSystem(offer.conversationId, 'PAYMENT_PROCESSING', { offerId });
          }
        }
        break;
      }
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.metadata?.donation === 'true') {
          const amount = session.amount_total || 0;
          const paymentRef = session.payment_intent as string | undefined;
          const { Donation } = await import('../models/donation.model');
          const donation = await Donation.findOneAndUpdate(
            { sessionId: session.id },
            { status: 'completed', paymentRef, amount, currency: session.currency?.toLowerCase() || 'eur' },
            { new: true }
          );
          // Patitas de impacto por la donación (1 Patita por euro) a la protectora del animal.
          try {
            const animalId = donation?.animalId || (session.metadata?.animalId as string | undefined);
            const patitas = Math.max(0, Math.round(amount / 100));
            if (animalId && Types.ObjectId.isValid(animalId) && patitas > 0) {
              const { Animal } = await import('../models/animal.model');
              const animal = await Animal.findById(animalId).select('shelter').lean();
              if (animal?.shelter) {
                const { User } = await import('../models/user.model');
                const { PatitaLog } = await import('../models/patitaLog.model');
                const granted = await User.updateOne(
                  { _id: animal.shelter, role: { $in: ['landlord', 'protectora'] } },
                  { $inc: { patitas } },
                );
                // Se apunta lo concedido de verdad para poder retirarlo si la
                // donación se reembolsa o se disputa.
                if (granted.modifiedCount === 1) {
                  await Donation.updateOne(
                    { sessionId: session.id },
                    { patitasGranted: patitas, patitasShelterId: String(animal.shelter) },
                  );
                }
                const donorId = donation?.userId && Types.ObjectId.isValid(String(donation.userId))
                  ? String(donation.userId)
                  : String(animal.shelter);
                await PatitaLog.create({
                  shelterId: animal.shelter,
                  userId: donorId,
                  animalId,
                  amount: patitas,
                  source: 'donation',
                  concept: 'Donación directa',
                });
              }
            }
          } catch (err: any) {
            logger.error({ err, sessionId: session.id }, 'Error generando Patitas por donación');
          }
        } else if (session.metadata?.sponsoredCouponId) {
          // Placement destacado pagado por el partner: activar el cupón como sponsored.
          const couponId = session.metadata.sponsoredCouponId;
          if (couponId && Types.ObjectId.isValid(couponId)) {
            const { Coupon } = await import('../models/coupon.model');
            await Coupon.findByIdAndUpdate(couponId, {
              sponsored: true,
              sponsorshipStatus: 'active',
              sponsorPaymentRef: (session.payment_intent as string) || session.id,
            });
          }
        } else if (session.metadata?.marketplaceOrderId) {
          await confirmMarketplaceSession(session);
        } else if (session.metadata?.deposit === 'true') {
          const contractId = session.metadata?.contractId;
          if (contractId) {
            const contract = await Contract.findById(contractId);
            if (contract && !contract.depositPaid) {
              contract.depositPaid = true;
              contract.depositPaidAt = new Date();
              await contract.save();
              await recordContractHistory(contract.id, 'depositPaid', 'Fianza pagada a través de la plataforma');
            }
          }
        }
        break;
      }
      // Checkout sin pagar que Stripe da por caducado (24h por defecto). Solo
      // aplica al marketplace: es el único flujo que reserva existencias antes
      // de cobrar, así que es el único que necesita liberarlas si nadie paga.
      case 'checkout.session.expired': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.metadata?.marketplaceOrderId) {
          const { releaseExpiredOrder } = await import('../controllers/marketplace.controller');
          await releaseExpiredOrder(session.metadata.marketplaceOrderId);
        }
        break;
      }
      // Pago diferido (SEPA y similares) cobrado por fin: ahora sí se confirma.
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.metadata?.marketplaceOrderId) {
          await confirmMarketplaceSession(session);
        }
        break;
      }
      // Pago diferido rechazado: el pedido no se cobrará, así que se cancela y
      // se devuelven las existencias, igual que con una sesión caducada.
      case 'checkout.session.async_payment_failed': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.metadata?.marketplaceOrderId) {
          const { releaseExpiredOrder } = await import('../controllers/marketplace.controller');
          await releaseExpiredOrder(session.metadata.marketplaceOrderId);
        }
        break;
      }
      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge;
        // Solo reembolsos totales: el parcial no tiene aún regla de prorrateo.
        if (charge.refunded === true) {
          const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
          if (pi) {
            await reverseMarketplaceOrder(pi, 'refunded', event.id);
            await reverseDonation(pi, 'refunded', 'Donación reembolsada', event.id);
          }
        }
        break;
      }
      case 'charge.dispute.created': {
        const dispute = event.data.object as Stripe.Dispute;
        const pi = typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id;
        if (pi) {
          await reverseMarketplaceOrder(pi, 'disputed', event.id);
          await reverseDonation(pi, 'disputed', 'Donación disputada', event.id);
        }
        break;
      }
      case 'charge.dispute.closed': {
        // Solo pedidos del marketplace: una donación disputada no recupera su
        // estado ni sus Patitas aunque se gane la disputa.
        const dispute = event.data.object as Stripe.Dispute;
        const pi = typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id;
        if (pi) {
          if (dispute.status === 'won') {
            await reverseMarketplaceOrder(pi, 'paid', event.id);
          } else if (dispute.status === 'lost') {
            await reverseMarketplaceOrder(pi, 'refunded', event.id);
          }
          // Otros cierres (`warning_closed`, etc.) no cambian el pedido.
        }
        break;
      }
    }
  } catch (err: any) {
    try {
      await ProcessedEvent.deleteOne({ provider: 'stripe', eventId: event.id });
    } catch {
      logger.error({ eventId: event.id }, 'No se pudo desmarcar el evento de Stripe tras fallar su procesado');
    }
    // Sin `err` ni el objeto del evento: los errores de Mongo pueden llevar datos de documentos.
    logger.error(
      { eventId: event.id, eventType: event.type, errName: err?.name, errCode: err?.code },
      'Error procesando webhook de Stripe; se devuelve 500 para que reintente',
    );
    return res.status(500).json({ error: 'webhook_processing_failed' });
  }

  res.json({ received: true });
});

export default r;
