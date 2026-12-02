import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AdoptionDetail from '../AdoptionDetail';

// «Proponer cita» en «Gestionar estado» abre el diálogo de visita: cambiar solo el
// estado reservaba el animal sin fecha ni `visit`.

jest.mock('react-hot-toast', () => {
  const toast: any = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { toast };
});

// react-router-dom v7 no resuelve bajo el jest de CRA (pide 'react-router/dom').
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...rest }: any) => <a href={to} {...rest}>{children}</a>,
  useParams: () => ({ id: 'a1' }),
}), { virtual: true });

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'landlord' } }),
}));

jest.mock('../../../components/chat/OpenChatButton', () => () => null);

jest.mock('../../../api/adoptions', () => {
  const actual = jest.requireActual('../../../api/adoptions');
  return {
    ADOPTION_STATUS_LABEL: actual.ADOPTION_STATUS_LABEL,
    adoptionStatusErrorMessage: actual.adoptionStatusErrorMessage,
    undoApprovalErrorMessage: actual.undoApprovalErrorMessage,
    getAdoption: jest.fn(),
    setAdoptionStatus: jest.fn(),
    proposeAdoptionVisit: jest.fn(),
    cancelAdoption: jest.fn(),
    undoAdoptionApproval: jest.fn(),
  };
});

const api = jest.requireMock('../../../api/adoptions');

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AdoptionDetail />
    </QueryClientProvider>,
  );
}

function futureDay() {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d.toLocaleDateString('en-CA');
}

beforeEach(() => {
  api.getAdoption.mockReset();
  api.getAdoption.mockResolvedValue({ status: 'en_revision', animal: { name: 'Luna' }, history: [] });
  api.setAdoptionStatus.mockReset();
  api.setAdoptionStatus.mockResolvedValue({ ok: true });
  api.proposeAdoptionVisit.mockReset();
  api.proposeAdoptionVisit.mockResolvedValue({ ok: true });
});

describe('Proponer cita desde el detalle de la solicitud', () => {
  it('«Proponer cita» abre el diálogo y no llama a setAdoptionStatus', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Proponer cita' }));

    const dialog = screen.getByRole('dialog', { name: 'Visita para conocer a Luna' });
    expect(within(dialog).getByText('Visita para conocer a Luna')).toBeInTheDocument();
    expect(api.setAdoptionStatus).not.toHaveBeenCalled();
  });

  it('al confirmar se llama a proposeAdoptionVisit', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Proponer cita' }));
    const dialog = screen.getByRole('dialog', { name: 'Visita para conocer a Luna' });
    fireEvent.change(dialog.querySelector('input[type=date]')!, { target: { value: futureDay() } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Proponer visita' }));

    await waitFor(() => expect(api.proposeAdoptionVisit).toHaveBeenCalledTimes(1));
    expect(api.proposeAdoptionVisit).toHaveBeenCalledWith('a1', expect.objectContaining({ at: expect.any(String) }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.setAdoptionStatus).not.toHaveBeenCalled();
  });
});
