import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AnimalsPublicList from '../AnimalsPublicList';

// FAC-186: las tarjetas de /animals solo enseñan los rasgos de carácter guardados.
// Antes, un animal sin personalidad salía con un «Sociable» inventado.

jest.mock('react-hot-toast', () => {
  const toast: any = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { __esModule: true, default: toast, toast };
});

// react-router-dom v7 no resuelve bajo el jest de CRA (pide 'react-router/dom').
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...rest }: any) => <a href={to} {...rest}>{children}</a>,
  useSearchParams: () => [new URLSearchParams(), jest.fn()],
}), { virtual: true });

// CRA activa resetMocks: las implementaciones se fijan en beforeEach.
jest.mock('../../../api/animals', () => ({ searchAnimals: jest.fn(), createAnimalAlert: jest.fn() }));

jest.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

jest.mock('../../../context/AuthModalContext', () => ({
  useAuthModal: () => ({ openAuth: jest.fn() }),
}));

jest.mock('../../../hooks/useAnimalFavorites', () => ({
  useAnimalFavorites: () => ({ ids: [], isFavorite: () => false, isPending: () => false, toggle: jest.fn() }),
}));

jest.mock('../../../components/PublicHeader', () => () => null);
jest.mock('../../../components/MobileBottomNav', () => () => null);

const animalsApi = jest.requireMock('../../../api/animals');

function withItems(items: any[]) {
  animalsApi.searchAnimals.mockResolvedValue({ items, total: items.length, page: 1, limit: 12, origen: null });
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AnimalsPublicList />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  withItems([]);
  animalsApi.createAnimalAlert.mockResolvedValue({});
});

describe('Catálogo /animals: rasgos de carácter en las tarjetas', () => {
  it('no inventa «Sociable» para un animal sin personalidad', async () => {
    withItems([
      { _id: 'a1', name: 'Luna', status: 'publicado', species: 'cat', images: [], personality: [] },
      { _id: 'a2', name: 'Toby', status: 'publicado', species: 'dog', images: [] },
      { _id: 'a3', name: 'Nala', status: 'publicado', species: 'dog', images: [], personality: null },
    ]);
    renderPage();

    await screen.findByText('Luna');
    expect(screen.getByText('Toby')).toBeInTheDocument();
    expect(screen.getByText('Nala')).toBeInTheDocument();
    expect(screen.queryByText('Sociable')).toBeNull();
  });

  it('muestra como mucho dos rasgos reales', async () => {
    withItems([
      { _id: 'a1', name: 'Luna', status: 'publicado', species: 'cat', images: [], personality: ['Tranquilo', 'Cariñoso', 'Juguetón'] },
    ]);
    renderPage();

    await screen.findByText('Luna');
    expect(screen.getByText('Tranquilo')).toBeInTheDocument();
    expect(screen.getByText('Cariñoso')).toBeInTheDocument();
    expect(screen.queryByText('Juguetón')).toBeNull();
    expect(screen.queryByText('Sociable')).toBeNull();
  });

  it('sigue mostrando «Sociable» si es un rasgo real', async () => {
    withItems([
      { _id: 'a1', name: 'Luna', status: 'publicado', species: 'cat', images: [], personality: ['Sociable'] },
    ]);
    renderPage();

    await screen.findByText('Luna');
    expect(screen.getAllByText('Sociable')).toHaveLength(1);
  });
});
