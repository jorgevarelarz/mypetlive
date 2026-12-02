import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AnimalDetail from '../AnimalDetail';

// La ficha enseña «Ver mi solicitud» si el adoptante ya pidió este animal.
// /api/adoptions/mine devuelve `id` (no `_id`): el enlace llevaba a /adoptions/undefined.

jest.mock('react-hot-toast', () => {
  const toast: any = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { __esModule: true, default: toast, toast };
});

// react-router-dom v7 no resuelve bajo el jest de CRA (pide 'react-router/dom').
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...rest }: any) => <a href={to} {...rest}>{children}</a>,
  Navigate: () => null,
  useNavigate: () => jest.fn(),
  useParams: () => ({ id: 'an1' }),
}), { virtual: true });

jest.mock('../../../api/client', () => ({
  API_BASE: '',
  api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() },
}));

// CRA activa resetMocks: las implementaciones se fijan en beforeEach.
jest.mock('../../../api/animals', () => ({ getAnimal: jest.fn() }));

jest.mock('../../../api/questionnaire', () => ({ getQuestionnaireByProtectora: jest.fn() }));

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'u1', role: 'adoptante' } }),
}));

jest.mock('../../../context/AuthModalContext', () => ({
  useAuthModal: () => ({ openAuth: jest.fn() }),
}));

jest.mock('../../../hooks/useAnimalFavorites', () => ({
  useAnimalFavorites: () => ({ toggle: jest.fn(), isFavorite: () => false }),
}));

jest.mock('../../../utils/usePageMeta', () => ({ usePageMeta: jest.fn() }));
jest.mock('../../../components/PublicHeader', () => () => null);
jest.mock('../../../utils/native', () => ({ shareLink: () => Promise.resolve(true) }));

const client = jest.requireMock('../../../api/client');
const animalsApi = jest.requireMock('../../../api/animals');
const questionnaireApi = jest.requireMock('../../../api/questionnaire');

function mineWith(item: { id: string; status: string; animalId: string }) {
  client.api.get.mockImplementation((url: string) => {
    if (url === '/api/adoptions/mine') {
      return Promise.resolve({
        data: {
          items: [
            {
              id: item.id,
              status: item.status,
              createdAt: '2026-11-01T10:00:00.000Z',
              animal: { _id: item.animalId, name: 'Luna', species: 'cat', images: [], status: 'publicado', shelter: 'sh1', code: 'ABC' },
              answers: [],
            },
          ],
          page: 1,
          limit: 20,
          total: 1,
        },
      });
    }
    return Promise.reject(new Error(`GET inesperado: ${url}`));
  });
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={qc}>
      <AnimalDetail />
    </QueryClientProvider>,
  );
  return { ...utils, qc };
}

// «Solicitar adopción» ya se ve mientras /mine carga: hay que esperar a que acabe.
async function waitForMine(qc: QueryClient) {
  await waitFor(() => expect(qc.getQueryState(['my-adoptions'])?.status).toBe('success'));
}

beforeEach(() => {
  client.api.get.mockReset();
  animalsApi.getAnimal.mockResolvedValue({
    _id: 'an1',
    name: 'Luna',
    status: 'publicado',
    shelter: { _id: 'sh1', name: 'Protectora' },
    images: [],
  });
  questionnaireApi.getQuestionnaireByProtectora.mockResolvedValue({ questions: [] });
});

describe('Ficha del animal: «Ver mi solicitud»', () => {
  it('«Ver mi solicitud» lleva a /adoptions/<id> con la respuesta real de /api/adoptions/mine', async () => {
    mineWith({ id: 'ad1', status: 'en_revision', animalId: 'an1' });
    renderPage();

    const links = await screen.findAllByText('Ver mi solicitud');
    expect(links).toHaveLength(2);
    links.forEach(el => expect(el.closest('a')).toHaveAttribute('href', '/adoptions/ad1'));

    document.querySelectorAll('a').forEach(a => expect(a.getAttribute('href') || '').not.toContain('undefined'));
  });

  // FAC-170: una solicitud rechazada o cancelada no se reabre (el servidor responde 409
  // `adoption_closed`), así que la ficha la enlaza y dice que está cerrada en vez de
  // ofrecer otra.
  it('una solicitud rechazada se enlaza con su estado y no ofrece otra', async () => {
    mineWith({ id: 'ad1', status: 'rechazada', animalId: 'an1' });
    const { qc } = renderPage();

    await screen.findAllByText('Luna');
    await waitForMine(qc);
    await waitFor(() => expect(screen.getAllByText('Tu solicitud fue rechazada.').length).toBeGreaterThan(0));
    for (const link of screen.getAllByText('Ver mi solicitud')) {
      expect(link.closest('a')).toHaveAttribute('href', '/adoptions/ad1');
    }
    expect(screen.queryByText('Solicitar adopción')).not.toBeInTheDocument();
  });

  it('una solicitud de otro animal no muestra «Ver mi solicitud»', async () => {
    mineWith({ id: 'ad1', status: 'en_revision', animalId: 'otro' });
    const { qc } = renderPage();

    await screen.findAllByText('Luna');
    await waitForMine(qc);
    await waitFor(() => expect(screen.getAllByText('Solicitar adopción').length).toBeGreaterThan(0));
    expect(screen.queryByText('Ver mi solicitud')).not.toBeInTheDocument();
  });
});

// FAC-189: el cuestionario de adopción es un diálogo para el teclado y el lector de
// pantalla: se anuncia con su título, el foco entra, Escape lo cierra y devuelve el
// foco al botón, y mientras se envía no se cierra.
describe('Ficha del animal: cuestionario accesible', () => {
  function sinSolicitudes() {
    client.api.get.mockImplementation((url: string) => {
      if (url === '/api/adoptions/mine') return Promise.resolve({ data: { items: [], page: 1, limit: 20, total: 0 } });
      return Promise.reject(new Error(`GET inesperado: ${url}`));
    });
  }

  async function abrirCuestionario() {
    sinSolicitudes();
    questionnaireApi.getQuestionnaireByProtectora.mockResolvedValue({ questions: ['¿Tienes jardín?'] });
    const utils = renderPage();
    await screen.findAllByText('Luna');
    await waitForMine(utils.qc);
    const boton = screen.getAllByRole('button', { name: 'Solicitar adopción' })[0];
    boton.focus();
    fireEvent.click(boton);
    const dialog = await screen.findByRole('dialog', { name: 'Cuestionario de adopción' });
    return { ...utils, boton, dialog };
  }

  it('al pulsar «Solicitar adopción» se abre un diálogo modal con el foco en su primer campo', async () => {
    const { dialog, container } = await abrirCuestionario();
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.querySelector('textarea')).toHaveFocus();
    expect(container).toHaveAttribute('inert');
    expect(container).toHaveAttribute('aria-hidden', 'true');
  });

  it('Escape lo cierra, la página deja de estar inerte y el foco vuelve al botón', async () => {
    const { boton, container } = await abrirCuestionario();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(boton).toHaveFocus();
    expect(container).not.toHaveAttribute('inert');
    expect(container).not.toHaveAttribute('aria-hidden');
  });

  it('mientras se envía, Escape no lo cierra y «Cancelar» está desactivado', async () => {
    const { dialog } = await abrirCuestionario();
    client.api.post.mockReturnValue(new Promise(() => {}));
    fireEvent.change(dialog.querySelector('textarea') as HTMLTextAreaElement, { target: { value: 'Sí' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar respuestas' }));
    await waitFor(() => expect(client.api.post).toHaveBeenCalled());
    await screen.findByRole('button', { name: 'Enviando...' });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Cuestionario de adopción' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
  });
});
