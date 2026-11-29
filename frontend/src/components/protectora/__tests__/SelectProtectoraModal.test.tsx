import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SelectProtectoraModal from '../SelectProtectoraModal';
import { listProtectoras } from '../../../api/protectoras';

// Con una protectora ya elegida, el selector volvía a ella cada vez que se
// elegía otra: no se podía cambiar la destinataria de las Patitas automáticas
// ni la protectora preferida en Cupones y en Mi mascota.

jest.mock('../../../api/protectoras', () => ({
  listProtectoras: jest.fn(),
}));

const mockedList = listProtectoras as jest.MockedFunction<typeof listProtectoras>;

const items = [
  { id: 'A', name: 'Protectora A' },
  { id: 'B', name: 'Protectora B' },
];

type Extra = { open?: boolean; selectedId?: string; onConfirm?: jest.Mock };

function renderModal({ open = true, selectedId, onConfirm = jest.fn() }: Extra = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (props: Extra) => (
    <QueryClientProvider client={client}>
      <SelectProtectoraModal
        open={props.open ?? true}
        selectedId={props.selectedId}
        onClose={jest.fn()}
        onConfirm={onConfirm}
      />
    </QueryClientProvider>
  );
  const utils = render(ui({ open, selectedId }));
  return { ...utils, onConfirm, rerenderWith: (props: Extra) => utils.rerender(ui(props)) };
}

const select = () => screen.getByRole('combobox') as HTMLSelectElement;

beforeEach(() => {
  mockedList.mockReset();
  mockedList.mockResolvedValue({ items });
});

describe('SelectProtectoraModal', () => {
  it('con selectedId A, elegir B y confirmar llama a onConfirm con B', async () => {
    const { onConfirm } = renderModal({ selectedId: 'A' });
    await screen.findByText('Protectora B');
    expect(select().value).toBe('A');

    fireEvent.change(select(), { target: { value: 'B' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith({ id: 'B', name: 'Protectora B' });
  });

  it('tras elegir B el select no vuelve a la protectora previa', async () => {
    renderModal({ selectedId: 'A' });
    await screen.findByText('Protectora B');

    fireEvent.change(select(), { target: { value: 'B' } });

    await waitFor(() => expect(select().value).toBe('B'));
    expect(select().value).toBe('B');
  });

  it('sin selectedId preselecciona la primera opción al cargar', async () => {
    renderModal();
    await screen.findByText('Protectora B');
    await waitFor(() => expect(select().value).toBe('A'));

    fireEvent.change(select(), { target: { value: 'B' } });
    expect(select().value).toBe('B');
  });

  it('al cerrar y reabrir vuelve a mostrar selectedId', async () => {
    const { rerenderWith } = renderModal({ selectedId: 'A' });
    await screen.findByText('Protectora B');

    fireEvent.change(select(), { target: { value: 'B' } });
    expect(select().value).toBe('B');

    rerenderWith({ open: false, selectedId: 'A' });
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    rerenderWith({ open: true, selectedId: 'A' });
    await screen.findByText('Protectora B');
    await waitFor(() => expect(select().value).toBe('A'));
  });
});
