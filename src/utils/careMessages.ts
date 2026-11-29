import { normalizeSpecies } from './species';

// Textos de los recordatorios de comida, arena y paseos.
//
// Hablan las mascotas: el aviso llega tres veces al día y tiene que apetecer
// leerlo. Si suena a alarma de la caldera, se silencia en una semana. Rotan
// para no repetirse, y ninguno usa adjetivos con género: la ficha no siempre
// dice si es macho o hembra, y «qué hambriento está Luna» chirría.
//
// `{n}` es el nombre (o los nombres) y `{t}` el tiempo que lleva sin marcarse.

export type CareKind = 'feed' | 'walk' | 'litter';
export type CareMode = 'time' | 'late';
type Line = [title: string, body: string];

const FEED_DOG: Line[] = [
  ['{n} tiene una pregunta 🐶', '«¿Eso que suena es mi cuenco? ¿No? ¿Y ahora? ¿Y AHORA?»'],
  ['Hora de comer de {n} 🍗', '«No es por meter prisa, pero llevo esperando desde que nací.»'],
  ['Alerta de tripa vacía 🚨', '{n} lleva un rato mirando el cuenco con mucha intensidad. Mucha.'],
  ['Toc, toc 🐾', '«Soy {n}. Vengo por lo de la comida. Te quiero, pero tengo hambre.»'],
  ['{n} ha visto la nevera abrirse 🐶', '«No sé qué has sacado, pero seguro que es para mí. ¿Verdad? ¿VERDAD?»'],
  ['Aviso de {n} 🍖', '«He revisado el cuenco seis veces. Sigue sin aparecer comida por arte de magia.»'],
  ['{n} ha calculado algo 🧮', '«Desde la última comida han pasado mil años perrunos. Más o menos.»'],
  ['Mensaje urgente de {n} 📣', '«Te traigo mi cuenco en la boca. Pista.»'],
  ['{n} ensaya su mejor cara 🥺', '«Ojos grandes, orejas atrás, cola a medio gas. Funciona siempre.»'],
  ['La tripa de {n} al habla 🐾', '«Aquí la tripa. {n} no se atreve a decírtelo, pero hay hambre.»'],
  ['{n} se ha sentado sin que se lo pidas 🐕', '«Mira qué bien me porto. Ahora, la recompensa: la comida.»'],
  ['Hora de comer de {n} ⏰', '«Mi reloj interno no falla nunca. Y dice que ya.»'],
  ['{n} ha olido algo 👃', '«No sé qué es, pero huele a comida y quiero participar.»'],
  ['Pregunta seria de {n} 🤔', '«Si yo te doy amor incondicional, ¿tú me das pienso incondicional?»'],
  ['{n} está junto al cuenco 🥣', '«No me muevo de aquí hasta que pase algo. Algo con comida.»'],
  ['Informe de {n} 📋', '«Cuenco: vacío. Barriga: vacía. Paciencia: también vacía.»'],
  ['{n} ha repasado sus trucos 🎩', '«Sé sentarme, dar la pata y poner cara de pena. Todo a la vez, si hace falta.»'],
  ['La comida de {n} 🍗', '«Te lo recuerdo por si se te había olvidado. A mí no se me olvida nunca.»'],
  ['{n} hace una propuesta 🤝', '«Tú me pones la comida y yo te dejo el sofá libre cinco minutos. Trato.»'],
];
const FEED_CAT: Line[] = [
  ['{n} solicita audiencia 🐱', '«Se ve el fondo del cuenco. Eso, para mí, es un cuenco vacío.»'],
  ['Mensaje de {n} 😾', '«Te lo digo con todo el cariño del mundo: me muero de hambre.»'],
  ['Hora de comer de {n} 🍽️', '«Si en cinco minutos no hay comida, empiezo a tirar cosas de la mesa.»'],
  ['{n} te está mirando 👀', '«Fijamente. Desde la cocina. Ya sabes por qué.»'],
  ['{n} ha tirado algo de la mesa 🐱', '«Ha sido sin querer. Bueno, con un poco de querer. Es que hay hambre.»'],
  ['Comunicado oficial de {n} 📜', '«Su Majestad informa de que la hora de comer ha llegado. Puntual, como siempre.»'],
  ['{n} te espera en la cocina 😼', '«En la encimera, donde sabes que no debo estar. Me quedo aquí hasta que haya comida.»'],
  ['Recordatorio de {n} 🍽️', '«Yo no pido. Yo informo de que el cuenco requiere tu atención.»'],
  ['{n} se frota contra tus piernas 🐾', '«No es cariño. Bueno, sí. Pero sobre todo es hambre.»'],
  ['{n} ha visto el fondo del cuenco 😿', '«Una visión terrible. Necesito que la arregles.»'],
  ['Hora de comer de {n} 🐟', '«Pescado, pollo, lo que sea. No soy de pedir mucho. Mentira: sí.»'],
  ['{n} lleva un rato maullando 📢', '«Y seguiré. Es mi forma de decir «por favor».»'],
  ['{n} te ha dejado un regalo 🎁', '«Un calcetín en tu cama. A cambio, quiero comida. Es un trueque justo.»'],
  ['Consulta de {n} 🤨', '«¿Sabes qué combina muy bien con este momento? Mi comida.»'],
  ['{n} se ha subido al teclado ⌨️', '«Escribiendo: cmidaaaaaa. Lo siento, no tengo pulgares.»'],
  ['Aviso felino de {n} 🐱', '«Puedo ignorarte todo el día, pero ahora mismo te necesito. Por la comida.»'],
  ['{n} parpadea despacio 😽', '«Es un gesto de amor. Y una petición de comida. Las dos cosas.»'],
  ['{n} ha revisado la despensa 🔍', '«Ahí dentro hay comida. Lo sé. Mis bigotes no mienten.»'],
  ['Hora del menú de {n} 🍽️', '«Hoy me apetece lo de siempre, pero servido ya.»'],
];
const FEED_OTHER: Line[] = [
  ['Hora de comer de {n} 🥕', '«Pequeño recordatorio de alguien pequeño con mucha hambre.»'],
  ['{n} te echa de menos 💛', '«Y a la comida también. Sobre todo a la comida.»'],
  ['Aviso de {n} 🍽️', '«Mi tripa ha convocado una reunión urgente. Orden del día: comida.»'],
  ['{n} reclama su menú 🥬', '«Algo verde, algo crujiente, algo ya.»'],
  ['Hora de comer de {n} 🌾', '«Mi tamaño es pequeño, pero mi hambre es enorme.»'],
  ['{n} ha mirado el comedero 👀', '«Tres veces. En la tercera ya se me ha escapado un suspiro.»'],
  ['Recordatorio de {n} 🍃', '«Las cosas importantes primero: la comida. Luego, todo lo demás.»'],
  ['{n} tiene una petición 📝', '«Una ración, por favor. Fresca, si puede ser. Gracias de antemano.»'],
  ['Mensaje de {n} 💬', '«Te recuerdo que en casa también vive alguien que come. Yo.»'],
  ['{n} hace ruiditos 🎵', '«Es mi canción de «hora de comer». Tiene una sola estrofa.»'],
  ['La tripa de {n} suena 🥁', '«Tan fuerte que se oye desde el salón. O casi.»'],
  ['{n} vigila el comedero 🔭', '«Sigue vacío. Seguiré vigilando hasta que cambie.»'],
  ['Hora de comer de {n} 🌻', '«Semillas, hojas, verdura… no me pongo exigente. Solo con la hora.»'],
];
const WALK_DOG: Line[] = [
  ['¿Paseo? ¿PASEO? 🐕', '{n} ha oído la palabra. Ya no hay vuelta atrás.'],
  ['{n} está en la puerta 🦮', '«No digo nada. Solo estoy aquí. Con la correa. Mirándote.»'],
  ['Hora del paseo de {n} 🌳', '«Hay árboles ahí fuera que todavía no he olido. Es urgente.»'],
  ['Reunión importante en el parque 🐾', '«Me esperan tres perros y una farola. No puedo faltar.»'],
  ['{n} ha traído la correa 🦮', '«No digo nada. La correa habla por mí.»'],
  ['Paseo de {n} a la vista 🌳', '«Me han dicho que hay un charco nuevo en el parque. Tengo que verlo.»'],
  ['{n} da vueltas en la entrada 🌀', '«Tres vueltas, cuatro, cinco… sigo hasta que cojas las llaves.»'],
  ['Agenda de {n} 📅', '«Hoy tengo: oler un árbol, saludar a un perro, oler otro árbol. Vamos tarde.»'],
  ['{n} ha oído las llaves 🔑', '«¿Era para salir? Dime que era para salir.»'],
  ['El barrio pregunta por {n} 🏘️', '«Los otros perros no saben nada de mí desde hace horas. Están preocupados.»'],
  ['{n} quiere estirar las patas 🐾', '«Cuatro patas, cero paseos. Las cuentas no salen.»'],
  ['Paseo pendiente de {n} 🌤️', '«Hace un día estupendo para olerlo todo. O un día normal. Da igual: vamos.»'],
  ['{n} tiene energía de sobra ⚡', '«Si no salimos, la gasto en el sofá. Tú eliges.»'],
  ['{n} mira por la ventana 🪟', '«Ahí fuera hay vida. Y palomas. Sobre todo palomas.»'],
  ['Hora de salir con {n} 🚶', '«Tú das un paseo, yo doy veinte. Todos ganamos.»'],
  ['{n} te ha dejado la pelota en los pies 🎾', '«Es una pista. La pelota quiere ir al parque. Y yo con ella.»'],
  ['Reunión en la farola de siempre 💡', '«{n} tiene mensajes pendientes de leer. Muy importantes.»'],
  ['{n} está haciendo estiramientos 🧘', '«Ya he calentado. Solo faltas tú.»'],
  ['Recordatorio de {n} 🌲', '«El parque no se va a pasear solo.»'],
  ['{n} suspira fuerte 😮‍💨', '«Muy fuerte. Al lado de la puerta. Por si no te habías dado cuenta.»'],
  ['La hora favorita de {n} ⏰', '«No la de comer (bueno, también). La del paseo.»'],
  ['{n} ha visto un gato por la ventana 🐈', '«Necesito salir a comentarlo con alguien.»'],
  ['Plan de {n} para hoy 🗺️', '«Ruta larga, ruta corta o ruta de oler cada esquina. Elige, pero elige ya.»'],
  ['{n} mueve la cola sin parar 🐕', '«Es que sé que vamos a salir. ¿Vamos a salir, no?»'],
];
const LITTER_CAT: Line[] = [
  ['{n} presenta una queja formal 🐱', '«Mi baño no está a la altura de mi categoría.»'],
  ['Toca cambiar la arena 🧹', '«Yo no digo nada, pero mi arenero sí. Y se le oye desde el salón.»'],
  ['Asunto delicado 😼', '«Hablemos del arenero. O mejor no hablemos: cámbialo.»'],
  ['El arenero de {n} 🧹', '«Tengo estándares. Ahora mismo, el arenero no los cumple.»'],
  ['{n} ha inspeccionado su baño 🔍', '«Resultado: suspenso. Se recupera con arena nueva.»'],
  ['Petición formal de {n} 📜', '«Solicito arena limpia. Adjunto mirada de desaprobación.»'],
  ['{n} lo ha pensado mucho 🤔', '«O cambias la arena o busco otro sitio. Y no te va a gustar cuál.»'],
  ['Aviso de {n} 😼', '«Soy de costumbres limpias. Mi arenero, de momento, no.»'],
  ['{n} ha olfateado el arenero 👃', '«Y he dado dos pasos atrás. Saca tus propias conclusiones.»'],
  ['Toca arena nueva para {n} ✨', '«Me lo merezco. Y tu salón también.»'],
  ['{n} reclama su spa 🛁', '«Arena limpia, por favor. Es mi único lujo.»'],
  ['Mensaje delicado de {n} 🙊', '«No quiero dar detalles. Solo diré: arenero.»'],
  ['{n} pone cara de asco 😾', '«No es por ti. Es por el arenero.»'],
  ['Recordatorio de {n} 🧽', '«Si mi baño brilla, yo brillo. Así funciona esto.»'],
  ['{n} escarba en el aire 🐾', '«Es lo que hago cuando el arenero ya no da para más.»'],
];
const LITTER_OTHER: Line[] = [
  ['Toca limpiar el rincón de {n} 🧹', '«Casa limpia, mascota feliz. Lo he leído en algún sitio.»'],
  ['{n} pide limpieza 🧽', '«Te dejo el sitio como lo encontraste… no. Te toca a ti.»'],
  ['El rincón de {n} pide cambio 🧹', '«Lecho limpio, mascota feliz. Y nariz humana feliz.»'],
  ['{n} quiere estrenar 🌾', '«Lecho nuevo, sitio limpio, siesta asegurada.»'],
  ['Limpieza para {n} 🧽', '«Mi casa también se limpia. Te lo digo por si acaso.»'],
  ['{n} ha reorganizado su rincón 🏠', '«Lo he dejado todo patas arriba. Tu turno.»'],
  ['Hora de limpiar lo de {n} ✨', '«Prometo ensuciarlo con calma esta vez.»'],
  ['{n} hace un aviso amable 💛', '«Mi rincón pide cambio a gritos. Bueno, a susurros.»'],
];

// Varias mascotas a la vez: un solo aviso, y en plural.
const GROUP: Record<CareKind, Line[]> = {
  feed: [
    ['{n} han montado un sindicato 🪧', '«Exigimos comida. Ya. Gracias. Te queremos.»'],
    ['Hora de comer en casa 🍽️', '{n} esperan en fila. Bueno, en fila no. Pero esperan.'],
    ['Coro de tripas 🎶', '{n} cantan a dúo. La canción se llama «¿y lo mío?».'],
    ['Huelga de cuencos vacíos 🪧', '{n} se han puesto de acuerdo por primera vez: hay hambre.'],
    ['{n} te esperan en la cocina 🍽️', '«Hemos hecho turnos para vigilar el cuenco. Nadie ha visto comida.»'],
    ['Asamblea de {n} 🗳️', '«Votación: ¿comemos ya? Resultado: sí, por unanimidad.»'],
    ['Concierto en la cocina 🎻', '{n} interpretan su gran éxito: «La comida se retrasa».'],
    ['{n} piden lo suyo 🥣', '«Uno, dos… todos con hambre. Las cuentas cuadran.»'],
  ],
  walk: [
    ['Excursión en grupo 🐕🐕', '{n} ya han votado: paseo. Por unanimidad.'],
    ['{n} están en la puerta 🦮', '«Venimos todos. Es innegociable.»'],
    ['Salida en grupo 🐾', '{n} ya tienen el recorrido pensado. Solo falta quien lleve las correas.'],
    ['{n} hacen cola en la puerta 🚪', '«El primero en salir es… da igual, salimos todos.»'],
    ['Expedición pendiente 🗺️', '{n} quieren explorar el barrio. Y te toca guiar.'],
  ],
  litter: [
    ['Toca limpiar 🧹', '{n} piden, con elegancia, un baño en condiciones.'],
    ['Comité de limpieza 😼', '«Estimado humano: el arenero. Atentamente, {n}.»'],
    ['Limpieza en grupo 🧹', '{n} lo comparten todo. Por eso el arenero necesita un repaso.'],
    ['Reclamación conjunta 📜', '«Quienes firman abajo, {n}, solicitan arena limpia.»'],
    ['Aviso compartido 😼', '{n} están de acuerdo en una cosa: toca limpiar.'],
  ],
};

// «Por olvido»: no sabemos si se ha olvidado de darle de comer o de apuntarlo,
// así que se pregunta con cariño, sin regañar.
const LATE: Record<CareKind, Line[]> = {
  feed: [
    ['¿Ha comido {n}? 🤔', '«Hace {t} que no me apuntas la comida. ¿Me la diste y se te olvidó marcarla? Te perdono.»'],
    ['{n} tiene una duda 🍽️', '«Hace {t} de mi última comida apuntada. Yo creo que me toca. Lo creo mucho.»'],
    ['{n} hace cuentas 🧮', '«Última comida apuntada: hace {t}. ¿Se te ha olvidado darme de comer o solo marcarlo?»'],
    ['Duda de {n} 🍽️', '«Hace {t} que la app no sabe nada de mi comida. Yo sí sé algo: hay hambre.»'],
    ['{n} repasa su diario 📖', '«Hace {t} de la última comida apuntada. Marca la siguiente, que me gusta tenerlo al día.»'],
    ['¿Todo bien con la comida de {n}? 🤔', '«Llevo {t} sin comida apuntada. Si ya he comido, apúntalo y salimos de dudas.»'],
  ],
  walk: [
    ['{n} se pregunta por el paseo 🐕', '«Hace {t} que no salimos. ¿O salimos y no lo apuntaste? Ya no me acuerdo de nada.»'],
    ['¿Y ese paseo de {n}? 🌳', '«Hace {t} sin paseo apuntado. Las farolas del barrio preguntan por mí.»'],
    ['{n} echa de menos la calle 🌳', '«Hace {t} sin paseo apuntado. Mis patas están en modo sofá.»'],
    ['Paseo sin apuntar de {n} 🐾', '«Hace {t} desde el último. ¿Salimos y se nos olvidó marcarlo? Dímelo tú.»'],
    ['{n} consulta su agenda 📅', '«Último paseo: hace {t}. Siguiente paseo: ¿ahora?»'],
    ['Las farolas preguntan por {n} 💡', '«Hace {t} que no paso a saludar. Van a pensar que me he mudado.»'],
  ],
  litter: [
    ['El arenero de {n} pide atención 🧹', '«Hace {t} que no lo cambias. O eso dice la app. Yo solo lo huelo.»'],
    ['Recordatorio delicado 😼', '«{n} aquí. Hace {t} sin arena nueva. No digo más.»'],
    ['{n} lleva la cuenta 🧮', '«Hace {t} sin arena nueva apuntada. Mi nariz también lleva la cuenta.»'],
    ['El arenero de {n} espera 🧹', '«Hace {t} desde el último cambio apuntado. ¿Se te olvidó marcarlo? Ojalá sea eso.»'],
    ['Recordatorio con cariño de {n} 😽', '«Hace {t} sin cambio de arena. Lo digo bajito, pero lo digo.»'],
  ],
};

// Para las pruebas: todas las frases, por grupo.
export const CARE_LINES = { FEED_DOG, FEED_CAT, FEED_OTHER, WALK_DOG, LITTER_CAT, LITTER_OTHER, GROUP, LATE };

function speciesLines(kind: CareKind, species?: string): Line[] {
  const s = normalizeSpecies(species);
  if (kind === 'walk') return WALK_DOG;
  if (kind === 'litter') return s === 'cat' ? LITTER_CAT : LITTER_OTHER;
  if (s === 'dog') return FEED_DOG;
  if (s === 'cat') return FEED_CAT;
  return FEED_OTHER;
}

/** «Luna», «Luna y Toby», «Luna, Toby y Nala». */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] || 'tu mascota';
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

/** «14 h», «3 días». */
export function elapsedLabel(hours: number): string {
  if (hours < 48) return `${Math.round(hours)} h`;
  return `${Math.round(hours / 24)} días`;
}

/**
 * El aviso para una o varias mascotas. `seed` elige la variante (cambia con el
 * día y la hora, así que no se repite la misma dos veces seguidas).
 */
export function careMessage(
  kind: CareKind,
  mode: CareMode,
  pets: Array<{ name?: string; species?: string }>,
  seed: number,
  hoursSince?: number,
): { title: string; body: string } {
  const names = pets.map(p => p.name || 'tu mascota');
  let lines: Line[];
  if (mode === 'late') lines = LATE[kind];
  else if (pets.length > 1) lines = GROUP[kind];
  else lines = speciesLines(kind, pets[0]?.species);

  const [title, body] = lines[Math.abs(seed) % lines.length];
  const fill = (text: string) =>
    text.replace(/\{n\}/g, joinNames(names)).replace(/\{t\}/g, elapsedLabel(hoursSince ?? 0));
  return { title: fill(title), body: fill(body) };
}
