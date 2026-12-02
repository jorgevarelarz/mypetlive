import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import WalkSheet from '../WalkSheet';

// FAC-189: el registro de paseo es un diálogo de verdad para el teclado. Sigue
// montado con open=false (DailyCareCard), así que cerrado no puede inertizar nada.

function inertos() {
  return Array.from(document.body.children).filter(el => el.hasAttribute('inert'));
}

describe('WalkSheet: accesible con teclado', () => {
  it('con open=false no hay diálogo ni nada inerte', () => {
    render(<WalkSheet open={false} onCancel={jest.fn()} onConfirm={jest.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(inertos()).toHaveLength(0);
  });

  it('con open=true el diálogo se llama «Marcar paseo», el foco está dentro y la página queda inerte', () => {
    const { container } = render(<WalkSheet open onCancel={jest.fn()} onConfirm={jest.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Marcar paseo' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(container).toHaveAttribute('inert');
    expect(container).toHaveAttribute('aria-hidden', 'true');
  });

  it('Escape llama a onCancel', () => {
    const onCancel = jest.fn();
    render(<WalkSheet open onCancel={onCancel} onConfirm={jest.fn()} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('con busy, Escape no llama a onCancel', () => {
    const onCancel = jest.fn();
    render(<WalkSheet open busy onCancel={onCancel} onConfirm={jest.fn()} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('al cerrarse la página deja de estar inerte y el foco vuelve a quien lo abrió', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { container, rerender } = render(<WalkSheet open onCancel={jest.fn()} onConfirm={jest.fn()} />);
    expect(opener).not.toHaveFocus();
    rerender(<WalkSheet open={false} onCancel={jest.fn()} onConfirm={jest.fn()} />);
    expect(container).not.toHaveAttribute('inert');
    expect(inertos()).toHaveLength(0);
    expect(opener).toHaveFocus();
    opener.remove();
  });
});
