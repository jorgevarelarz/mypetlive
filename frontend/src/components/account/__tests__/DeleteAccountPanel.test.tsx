import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DeleteAccountPanel from '../DeleteAccountPanel';

// FAC-189: el diálogo de borrar la cuenta atrapa el foco, Escape lo cierra y,
// mientras se borra, ni Escape ni el clic en el fondo lo cierran.

jest.mock('react-hot-toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

// react-router-dom v7 no resuelve bajo el jest de CRA (pide 'react-router/dom').
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'u1', role: 'adoptante', email: 'a@b.es' }, logout: jest.fn() }),
}));

jest.mock('../../../api/auth', () => ({ getDeletionCheck: jest.fn(), deleteMyAccount: jest.fn() }));

const authApi = jest.requireMock('../../../api/auth');

function inertos() {
  return Array.from(document.body.children).filter(el => el.hasAttribute('inert'));
}

// CRA activa resetMocks: las implementaciones se fijan en beforeEach.
beforeEach(() => {
  authApi.getDeletionCheck.mockResolvedValue({ canDelete: true, blockers: [], confirmWith: 'password' });
  authApi.deleteMyAccount.mockReturnValue(new Promise(() => {}));
});

async function abrir() {
  const utils = render(<DeleteAccountPanel />);
  const boton = screen.getByRole('button', { name: 'Borrar mi cuenta' });
  boton.focus();
  fireEvent.click(boton);
  const dialog = await screen.findByRole('dialog', { name: '¿Borrar tu cuenta?' });
  await screen.findByText('Para confirmar, escribe tu contraseña');
  return { ...utils, boton, dialog };
}

describe('DeleteAccountPanel: accesible con teclado', () => {
  it('sin abrir, nada tiene inert', () => {
    render(<DeleteAccountPanel />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(inertos()).toHaveLength(0);
  });

  it('al abrirlo se llama «¿Borrar tu cuenta?», el foco está dentro y la página queda inerte', async () => {
    const { dialog, container } = await abrir();
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(container).toHaveAttribute('inert');
    expect(container).toHaveAttribute('aria-hidden', 'true');
  });

  it('Escape lo cierra y el foco vuelve a «Borrar mi cuenta»', async () => {
    const { boton, container } = await abrir();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(boton).toHaveFocus();
    expect(container).not.toHaveAttribute('inert');
    expect(inertos()).toHaveLength(0);
  });

  it('mientras se borra, ni Escape ni el clic en el fondo lo cierran', async () => {
    const { dialog } = await abrir();
    fireEvent.change(dialog.querySelector('input[type="password"]') as HTMLInputElement, { target: { value: 'secreto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y borrar' }));
    await screen.findByText('Borrando…');
    expect(authApi.deleteMyAccount).toHaveBeenCalledWith({ password: 'secreto' });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: '¿Borrar tu cuenta?' })).toBeInTheDocument();

    // El fondo es el padre del contenedor con role="dialog".
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(screen.getByRole('dialog', { name: '¿Borrar tu cuenta?' })).toBeInTheDocument();
  });
});
