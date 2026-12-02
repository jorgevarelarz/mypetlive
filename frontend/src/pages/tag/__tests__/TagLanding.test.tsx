import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TagLanding from '../TagLanding';

// FAC-188: quien escanea la chapa en la calle, con poca cobertura, veía
// «Chapa no reconocida» ante un fallo de red o un 5xx. Solo el 404 (y el 400
// invalid_code) dicen que la chapa no existe; el resto es un fallo temporal.

jest.mock('react-hot-toast', () => {
  const toast: any = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { __esModule: true, default: toast, toast };
});

// react-router-dom v7 no resuelve bajo el jest de CRA (pide 'react-router/dom').
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...rest }: any) => <a href={to} {...rest}>{children}</a>,
  Navigate: ({ to }: any) => <div data-testid="navigate">{to}</div>,
  useNavigate: () => jest.fn(),
  useParams: () => ({ code: 'ABC123' }),
}), { virtual: true });

// CRA activa resetMocks: las implementaciones se fijan en beforeEach.
jest.mock('../../../api/tags', () => ({ resolveTag: jest.fn(), claimTag: jest.fn() }));
jest.mock('../../../api/animals', () => ({ listMyPets: jest.fn() }));
jest.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('../../../utils/usePageMeta', () => ({ usePageMeta: jest.fn() }));
jest.mock('../../../components/BackButton', () => () => null);

const tagsApi = jest.requireMock('../../../api/tags');
const animalsApi = jest.requireMock('../../../api/animals');

const CONNECTION_TEXT = 'No hemos podido leer la chapa ahora mismo. Comprueba tu conexión e inténtalo de nuevo.';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TagLanding />
    </QueryClientProvider>,
  );
}

function httpError(status: number, error?: string) {
  return Object.assign(new Error(`HTTP ${status}`), { response: { status, data: error ? { error } : {} } });
}

beforeEach(() => {
  tagsApi.resolveTag.mockReset();
  tagsApi.claimTag.mockReset();
  animalsApi.listMyPets.mockResolvedValue({ items: [] });
});

describe('TagLanding: chapa inexistente frente a fallo temporal', () => {
  it('un fallo de red muestra el aviso temporal con Reintentar, no «Chapa no reconocida»', async () => {
    tagsApi.resolveTag.mockRejectedValue(new Error('Network Error'));
    renderPage();

    expect(await screen.findByText(CONNECTION_TEXT)).toBeInTheDocument();
    expect(screen.getByText('No hemos podido leer la chapa')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled();
    expect(screen.queryByText('Chapa no reconocida')).not.toBeInTheDocument();
    expect(screen.queryByText(/No existe ninguna chapa/)).not.toBeInTheDocument();
  });

  it('un 500 muestra el aviso temporal', async () => {
    tagsApi.resolveTag.mockRejectedValue(httpError(500));
    renderPage();

    expect(await screen.findByText(CONNECTION_TEXT)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
    expect(screen.queryByText('Chapa no reconocida')).not.toBeInTheDocument();
  });

  it('Reintentar vuelve a consultar y, si la chapa está vinculada, va al pasaporte', async () => {
    let resolveSecond: (v: any) => void = () => {};
    tagsApi.resolveTag
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockImplementationOnce(() => new Promise((res) => { resolveSecond = res; }));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));

    // Mientras el reintento está en curso: «Reintentando…» y deshabilitado.
    const busy = await screen.findByRole('button', { name: 'Reintentando…' });
    expect(busy).toBeDisabled();

    resolveSecond({ status: 'vinculada', code: 'ABC123', animal: { code: 'LUNA-472', name: 'Luna' } });

    expect(await screen.findByTestId('navigate')).toHaveTextContent('/p/LUNA-472');
    expect(tagsApi.resolveTag).toHaveBeenCalledTimes(2);
  });

  it('Reintentar con la chapa libre y sin sesión muestra «Esta chapa está sin asignar»', async () => {
    tagsApi.resolveTag
      .mockRejectedValueOnce(httpError(503))
      .mockResolvedValueOnce({ status: 'libre', code: 'ABC123' });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Esta chapa está sin asignar')).toBeInTheDocument();
    expect(screen.queryByText(CONNECTION_TEXT)).not.toBeInTheDocument();
  });

  it('un 404 sigue mostrando «Chapa no reconocida» sin Reintentar', async () => {
    tagsApi.resolveTag.mockRejectedValue(httpError(404, 'tag_not_found'));
    renderPage();

    expect(await screen.findByText('Chapa no reconocida')).toBeInTheDocument();
    expect(screen.getByText('ABC123')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(screen.queryByText(CONNECTION_TEXT)).not.toBeInTheDocument();
  });

  it('un 400 invalid_code muestra «Chapa no reconocida»', async () => {
    tagsApi.resolveTag.mockRejectedValue(httpError(400, 'invalid_code'));
    renderPage();

    expect(await screen.findByText('Chapa no reconocida')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('un 410 sigue mostrando «Chapa anulada»', async () => {
    tagsApi.resolveTag.mockRejectedValue(httpError(410, 'tag_revoked'));
    renderPage();

    expect(await screen.findByText('Chapa anulada')).toBeInTheDocument();
    expect(screen.queryByText('Chapa no reconocida')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });
});
