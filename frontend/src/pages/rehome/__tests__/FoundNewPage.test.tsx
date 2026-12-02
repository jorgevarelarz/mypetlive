import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FoundNewPage from '../FoundNewPage';
import { uploadImage } from '../../../api/uploads';

// Quien usa solo el teclado o un lector de pantalla tiene que poder añadir
// fotos: sin ellas, «Publicar como encontrado» no se habilita nunca.

jest.mock('react-hot-toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

// react-router-dom v7 no resuelve bajo el jest de CRA (pide 'react-router/dom').
jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
}), { virtual: true });

jest.mock('../../../api/uploads', () => ({ uploadImage: jest.fn() }));

const mockUpload = uploadImage as jest.Mock;

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <FoundNewPage />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  jest.restoreAllMocks();
  mockUpload.mockReset();
});

describe('He encontrado un animal: subir fotos con el teclado', () => {
  it('el botón Añadir fotos es enfocable y abre el selector', () => {
    const clickSpy = jest.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    const { container } = renderPage();

    const add = screen.getByRole('button', { name: 'Añadir fotos' });
    add.focus();
    expect(document.activeElement).toBe(add);

    fireEvent.click(add);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy.mock.instances[0]).toBe(container.querySelector('input[type="file"]'));
  });

  it('anuncia la subida y habilita publicar al terminar', async () => {
    let resolveUpload!: (v: { url: string }) => void;
    mockUpload.mockReturnValue(new Promise(r => { resolveUpload = r; }));
    const { container } = renderPage();

    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } });

    expect(screen.getByRole('status')).toHaveTextContent('Subiendo fotos…');
    const add = screen.getByRole('button', { name: 'Añadir fotos' });
    expect(add).toBeDisabled();
    expect(add).toHaveTextContent('Subiendo…');

    await act(async () => { resolveUpload({ url: '/uploads/a.jpg' }); });

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(''));
    expect(container.querySelector('img[src$="/uploads/a.jpg"]')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Añadir fotos' })).toBeEnabled();

    fireEvent.change(screen.getByLabelText('Dónde lo encontraste'), { target: { value: 'Playa de Santa Cristina' } });
    expect(screen.getByRole('button', { name: 'Publicar como encontrado' })).toBeEnabled();
  });
});
