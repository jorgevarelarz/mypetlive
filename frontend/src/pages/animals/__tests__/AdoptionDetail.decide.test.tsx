import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import AdoptionDetail from '../AdoptionDetail';
import * as adoptionsApi from '../../../api/adoptions';

// En la ficha de la solicitud, los botones de «Gestionar estado» cambiaban el
// estado con un toque: aprobar traspasaba el animal sin preguntar, rechazar no
// pedía motivo y pedir información no decía qué. Ahora pide lo mismo que el panel.

jest.mock('react-hot-toast', () => {
  const toast: any = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { toast };
});

// react-router-dom v7 no resuelve bajo el jest de CRA (pide 'react-router/dom').
jest.mock('react-router-dom', () => ({
  useParams: () => ({ id: 'ad1' }),
  Link: ({ to, children, ...rest }: any) => <a href={typeof to === 'string' ? to : '#'} {...rest}>{children}</a>,
}), { virtual: true });

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'landlord' } }),
}));

jest.mock('../../../components/chat/OpenChatButton', () => () => null);
jest.mock('../../../components/chat/ProposeVisitDialog', () => () => null);

function adoption(status: string) {
  return {
    _id: 'ad1',
    status,
    createdAt: '2026-11-01T10:00:00.000Z',
    animal: { name: 'Luna', species: 'dog', images: [] },
    adopter: { name: 'Ana' },
    history: [],
  };
}

let setStatusSpy: jest.SpyInstance;

function renderDetail(status: string) {
  jest.spyOn(adoptionsApi, 'getAdoption').mockResolvedValue(adoption(status));
  setStatusSpy = jest.spyOn(adoptionsApi, 'setAdoptionStatus').mockResolvedValue({ ok: true, id: 'ad1', status: status as any });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AdoptionDetail />
    </QueryClientProvider>,
  );
}

const button = (name: string) => screen.findByRole('button', { name });

afterEach(() => jest.restoreAllMocks());

describe('Ficha de la solicitud: decidir el estado', () => {
  it('cancelar la confirmación de aprobar no llama a la API', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(false);
    renderDetail('preaprobada');
    fireEvent.click(await button('Aprobar adopción'));
    expect(window.confirm).toHaveBeenCalled();
    expect(setStatusSpy).not.toHaveBeenCalled();
  });

  it('confirmar la aprobación llama a la API', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    renderDetail('preaprobada');
    fireEvent.click(await button('Aprobar adopción'));
    await waitFor(() => expect(setStatusSpy).toHaveBeenCalledWith('ad1', 'aprobada', undefined));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Estado actualizado'));
  });

  it('pedir información con la nota vacía no llama a la API', async () => {
    jest.spyOn(window, 'prompt').mockReturnValue('   ');
    renderDetail('en_revision');
    fireEvent.click(await button('Pedir información'));
    expect(toast.error).toHaveBeenCalledWith('Indica qué información necesitas para que el adoptante sepa qué enviarte.');
    expect(setStatusSpy).not.toHaveBeenCalled();
  });

  it('pedir información con texto lo envía recortado', async () => {
    jest.spyOn(window, 'prompt').mockReturnValue('  Fotos de la casa ');
    renderDetail('en_revision');
    fireEvent.click(await button('Pedir información'));
    await waitFor(() => expect(setStatusSpy).toHaveBeenCalledWith('ad1', 'info_adicional', 'Fotos de la casa'));
  });

  it('cancelar el motivo de rechazo no rechaza', async () => {
    jest.spyOn(window, 'prompt').mockReturnValue(null);
    renderDetail('en_revision');
    fireEvent.click(await button('Rechazar'));
    expect(window.prompt).toHaveBeenCalled();
    expect(setStatusSpy).not.toHaveBeenCalled();
  });

  it('rechazar con el prompt vacío rechaza sin nota', async () => {
    jest.spyOn(window, 'prompt').mockReturnValue('');
    renderDetail('en_revision');
    fireEvent.click(await button('Rechazar'));
    await waitFor(() => expect(setStatusSpy).toHaveBeenCalledWith('ad1', 'rechazada', undefined));
  });

  it('rechazar con motivo lo envía como nota', async () => {
    jest.spyOn(window, 'prompt').mockReturnValue('No tiene jardín');
    renderDetail('en_revision');
    fireEvent.click(await button('Rechazar'));
    await waitFor(() => expect(setStatusSpy).toHaveBeenCalledWith('ad1', 'rechazada', 'No tiene jardín'));
  });

  it('desactiva los botones mientras se guarda', async () => {
    jest.spyOn(window, 'prompt').mockReturnValue('No tiene jardín');
    renderDetail('en_revision');
    let finish: (v?: any) => void = () => {};
    setStatusSpy.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(await button('Rechazar'));

    expect(await button('Guardando…')).toBeDisabled();
    for (const name of ['Proponer cita', 'Pedir información', 'Preaprobar']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    // Un segundo clic mientras guarda no lanza otra petición.
    fireEvent.click(screen.getByRole('button', { name: 'Preaprobar' }));
    expect(setStatusSpy).toHaveBeenCalledTimes(1);

    finish({ ok: true });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rechazar' })).not.toBeDisabled());
    expect(screen.queryByText('Guardando…')).not.toBeInTheDocument();
  });

  it('si la petición falla, reactiva los botones y avisa', async () => {
    jest.spyOn(window, 'prompt').mockReturnValue('No tiene jardín');
    renderDetail('en_revision');
    setStatusSpy.mockRejectedValue({ response: { status: 500, data: {} } });
    fireEvent.click(await button('Rechazar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rechazar' })).not.toBeDisabled());
  });
});
