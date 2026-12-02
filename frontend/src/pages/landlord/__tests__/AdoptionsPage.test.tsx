import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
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
    proposeAdoptionVisit: jest.fn(),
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
  api.proposeAdoptionVisit.mockReset();
  api.proposeAdoptionVisit.mockResolvedValue({ ok: true });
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

describe('Proponer cita abre el diálogo de visita', () => {
  // Antes «Proponer cita» solo cambiaba el estado: reservaba el animal sin fecha ni
  // `visit`, y el adoptante leía que tenía una visita que no salía en Citas.
  beforeEach(() => {
    api.listAllAdoptionsForMyAnimals.mockReset();
    api.listAllAdoptionsForMyAnimals.mockResolvedValue({
      items: [{ id: 'a1', status: 'en_revision', animal: { name: 'Luna' }, adopter: { name: 'Ana' } }],
    });
  });

  function futureDay() {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toLocaleDateString('en-CA');
  }

  it('pulsar «Proponer cita» abre el diálogo y no llama a setAdoptionStatus', async () => {
    renderPage();

    fireEvent.click(await screen.findByText('Proponer cita'));

    const dialog = screen.getByRole('dialog', { name: 'Visita para conocer a Luna' });
    expect(within(dialog).getByText('Visita para conocer a Luna')).toBeInTheDocument();
    expect(setAdoptionStatus).not.toHaveBeenCalled();
  });

  it('confirmar el diálogo llama a proposeAdoptionVisit', async () => {
    renderPage();

    fireEvent.click(await screen.findByText('Proponer cita'));
    const dialog = screen.getByRole('dialog', { name: 'Visita para conocer a Luna' });
    fireEvent.change(dialog.querySelector('input[type=date]')!, { target: { value: futureDay() } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Proponer visita' }));

    await waitFor(() => expect(api.proposeAdoptionVisit).toHaveBeenCalledTimes(1));
    expect(api.proposeAdoptionVisit).toHaveBeenCalledWith('a1', expect.objectContaining({ at: expect.any(String) }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // El listado se vuelve a cargar tras proponer la visita.
    await waitFor(() => expect(api.listAllAdoptionsForMyAnimals).toHaveBeenCalledTimes(2));
    expect(setAdoptionStatus).not.toHaveBeenCalled();
  });

  it('cerrar el diálogo no cambia nada', async () => {
    renderPage();

    fireEvent.click(await screen.findByText('Proponer cita'));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(setAdoptionStatus).not.toHaveBeenCalled();
    expect(api.proposeAdoptionVisit).not.toHaveBeenCalled();
    expect(screen.getByText('Proponer cita')).toBeInTheDocument();
  });
});
