import { screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadProfile, saveProfile } from '../profile/profile-cookie.ts';
import { buildPlayer, buildView } from '../test/builders.ts';
import { renderApp } from '../test/render-app.tsx';
import { PokerTable } from './PokerTable.tsx';

const profile = { name: 'Bob', avatar: 'data:image/webp;base64,UklGRg==' };

async function editProfile() {
  saveProfile(profile);
  const view = buildView({
    phase: 'voting',
    round: 1,
    youId: 'bob',
    players: [buildPlayer({ id: 'alice', isAdmin: true }), buildPlayer({ id: 'bob', ...profile })],
  });
  const rendered = renderApp(<PokerTable view={view} online />);
  await rendered.user.click(screen.getByRole('button', { name: 'Profil bearbeiten' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Profil bearbeiten' }));
  return {
    ...rendered,
    view,
    dialog,
    name: dialog.getByLabelText('Dein Name'),
    save: dialog.getByRole('button', { name: 'Speichern' }),
  };
}

describe('Profil am Tisch', () => {
  beforeAll(() => {
    // jsdom kennt das Dialogelement, aber noch nicht dessen Browser-Methoden.
    const { showModal, close } = HTMLDialogElement.prototype;
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    return () => {
      Object.assign(HTMLDialogElement.prototype, { showModal, close });
    };
  });

  it('übernimmt den neuen Namen und entfernt das Foto erst beim Speichern', async () => {
    const { user, client, dialog, name, save } = await editProfile();
    await user.click(dialog.getByRole('button', { name: 'Foto entfernen' }));
    await user.clear(name);
    await user.type(name, '   ');
    expect(save).toBeDisabled();
    await user.type(name, 'Robert ');
    expect(loadProfile()).toEqual(profile);

    await user.click(save);

    const next = { name: 'Robert', avatar: null };
    expect(client.callsOf('setProfile')).toEqual([[next]]);
    expect(loadProfile()).toEqual(next);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('verwirft beim Abbrechen den Entwurf, ohne ihn zu senden oder zu speichern', async () => {
    const { user, client, dialog, name } = await editProfile();
    await user.type(name, 'by');
    await user.click(dialog.getByRole('button', { name: 'Foto entfernen' }));

    await user.click(dialog.getByRole('button', { name: 'Abbrechen' }));

    expect(client.callsOf('setProfile')).toEqual([]);
    expect(loadProfile()).toEqual(profile);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('behält bei einem Serverfehler den Entwurf und das bisherige Cookie', async () => {
    const { user, client, dialog, name, save } = await editProfile();
    client.respond('setProfile', { ok: false, error: 'server-unreachable' });

    await user.clear(name);
    await user.type(name, 'Robert');
    await user.click(save);

    expect(await dialog.findByRole('alert')).toHaveTextContent('Der Server antwortet gerade nicht');
    expect(name).toHaveValue('Robert');
    expect(loadProfile()).toEqual(profile);
  });

  it('erklärt eine unterbrochene Verbindung und erlaubt das Speichern nach der Rückkehr', async () => {
    const { user, rerender, view, dialog, name, save } = await editProfile();
    await user.type(name, 'by');

    rerender(<PokerTable view={view} online={false} />);

    expect(dialog.getByRole('alert')).toHaveTextContent('Verbindung unterbrochen');
    expect(save).toBeDisabled();
    rerender(<PokerTable view={view} online />);
    expect(save).toBeEnabled();
    expect(name).toHaveValue('Bobby');
  });
});
