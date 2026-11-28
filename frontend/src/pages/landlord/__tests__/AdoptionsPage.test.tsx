import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AdoptionsPage from '../AdoptionsPage';
import { setAdoptionStatus } from '../../../api/adoptions';

// «Rechazar» pide el motivo con un prompt. `rechazada` es un estado final que
// avisa al adoptante por correo y push: pulsar «Cancelar» no puede rechazar.

jest.mock('react-hot-toast', () => {
  const toast: any = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { toast };
});

// react-router-dom v7 no resuelve bajo el jest de CRA (pide 'react-router/dom').
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...rest }: any) => <a href={to} {...rest}>{children}</a>,
}), { virtual: true });

jest.mock('../../../api/adoptions', () => {
  const actual = jest.requireActual('../../../api/adoptions');
  return {
    ADOPTION_STATUS_LABEL: actual.ADOPTION_STATUS_LABEL,
    adoptionStatusErrorMessage: actual.adoptionStatusErrorMessage,
    listAllAdoptionsForMyAnimals: jest.fn(),
    setAdoptionStatus: jest.fn(),
  };
});

const api = jest.requireMock('../../../api/adoptions');

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AdoptionsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.listAllAdoptionsForMyAnimals.mockResolvedValue({
    items: [{ id: 'a1', status: 'recibida', animal: { name: 'Luna' }, adopter: { name: 'Ana' } }],
  });
  api.setAdoptionStatus.mockReset();
  api.setAdoptionStatus.mockResolvedValue({ ok: true });
});

afterEach(() => jest.restoreAllMocks());

describe('Rechazar una solicitud de adopción', () => {
  it('cancelar el motivo del rechazo no rechaza la solicitud', async () => {
    const prompt = jest.spyOn(window, 'prompt').mockReturnValue(null);
    renderPage();

    fireEvent.click(await screen.findByText('Rechazar'));

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(setAdoptionStatus).not.toHaveBeenCalled();
    expect(screen.queryByText('Guardando…')).not.toBeInTheDocument();
    expect(screen.getByText('Rechazar')).toBeInTheDocument();
  });

  it('aceptar sin motivo rechaza con note undefined', async () => {
    jest.spyOn(window, 'prompt').mockReturnValue('');
    renderPage();

    fireEvent.click(await screen.findByText('Rechazar'));

    await waitFor(() => expect(setAdoptionStatus).toHaveBeenCalledWith('a1', 'rechazada', undefined));
  });

  it('el motivo se envía recortado', async () => {
    jest.spyOn(window, 'prompt').mockReturnValue('  No tiene jardín  ');
    renderPage();

    fireEvent.click(await screen.findByText('Rechazar'));

    await waitFor(() => expect(setAdoptionStatus).toHaveBeenCalledWith('a1', 'rechazada', 'No tiene jardín'));
  });
});
