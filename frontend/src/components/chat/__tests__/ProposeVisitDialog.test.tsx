import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ProposeVisitDialog from '../ProposeVisitDialog';

// FAC-189: la propuesta de visita se anuncia con su título, atrapa el foco y Escape la cierra.

jest.mock('react-hot-toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../../../api/adoptions', () => ({ proposeAdoptionVisit: jest.fn() }));

describe('ProposeVisitDialog: accesible con teclado', () => {
  it('se llama «Visita para conocer a Luna», el foco está dentro y la página queda inerte', () => {
    const { container } = render(<ProposeVisitDialog adoptionId="ad1" animalName="Luna" onClose={jest.fn()} onDone={jest.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Visita para conocer a Luna' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(container).toHaveAttribute('inert');
  });

  it('Escape llama a onClose', () => {
    const onClose = jest.fn();
    render(<ProposeVisitDialog adoptionId="ad1" animalName="Luna" onClose={onClose} onDone={jest.fn()} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
