import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { ChoiceChips } from '@/components/choice-chips';
import { TextField } from '@/components/form';
import { ListGroup, ListRow } from '@/components/list';
import type { AdminRole, AdminUserDto } from '@/data/admin/admin-dto';
import { MIN_PASSWORD_LENGTH } from '@/domain/admin/password';
import { confirmAction } from '@/lib/confirm';
import { Spacing } from '@/theme/tokens';

import { ActionFeedback, AdminScreen, FormCard, ResourceGate, ROLE_LABELS, type AdminScreenContext } from './admin-ui';
import { useAdminAction, useAdminResource } from './use-admin';

const ROLE_OPTIONS: readonly { value: AdminRole; label: string }[] = [
  { value: 'editor', label: 'Editor' },
  { value: 'admin', label: 'Admin' },
  { value: 'owner', label: 'Owner' },
];

const ROLE_DESCRIPTIONS: Record<AdminRole, string> = {
  editor: 'Editor: prepares drafts. Cannot publish.',
  admin: 'Admin: edits and publishes, changes masjid and app settings, reads the change history.',
  owner: 'Owner: everything an admin can do, plus managing admin accounts.',
};

export function UsersScreen() {
  return <AdminScreen capability="users.manage">{(admin) => <UsersManager admin={admin} />}</AdminScreen>;
}

function UsersManager({ admin }: { admin: AdminScreenContext }) {
  const resource = useAdminResource('users', (api) => api.listUsers());
  const [selectedId, setSelectedId] = useState<string | null>(null);

  return (
    <>
      <AppText variant="subhead" color="textSecondary" style={styles.note}>
        Give each committee member their own account, so the change history shows who made each change.
      </AppText>
      <ResourceGate resource={resource}>
        {(list) => {
          const selected = list.items.find((user) => user.id === selectedId) ?? null;
          return (
            <>
              <ListGroup title="Admin accounts" footer="Tap an account to change its role or access.">
                {list.items.map((user) => (
                  <ListRow
                    key={user.id}
                    title={user.email}
                    subtitle={[
                      ROLE_LABELS[user.role],
                      user.is_active ? null : 'Access removed',
                      user.auth_user_id === admin.me.auth_user_id ? 'You' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    accessory={user.id === selectedId ? 'selected' : 'none'}
                    onPress={() => setSelectedId(user.id === selectedId ? null : user.id)}
                  />
                ))}
              </ListGroup>
              {selected ? (
                <UserEditor
                  key={selected.id}
                  user={selected}
                  isSelf={selected.auth_user_id === admin.me.auth_user_id}
                  onChanged={resource.reload}
                />
              ) : null}
            </>
          );
        }}
      </ResourceGate>
      <NewUserForm onCreated={resource.reload} />
    </>
  );
}

function UserEditor({ user, isSelf, onChanged }: { user: AdminUserDto; isSelf: boolean; onChanged: () => void }) {
  const action = useAdminAction();
  const [role, setRole] = useState<AdminRole>(user.role);

  const saveRole = async () => {
    const confirmed = await confirmAction({
      title: `Make ${user.email} ${ROLE_LABELS[role].toLowerCase()}?`,
      message: ROLE_DESCRIPTIONS[role],
      confirmLabel: 'Change role',
    });
    if (!confirmed) {
      return;
    }
    const saved = await action.run((api) => api.updateUser(user.id, { role }), { notice: 'Role changed.' });
    if (saved) {
      onChanged();
    }
  };

  const setActive = async (isActive: boolean) => {
    const confirmed = await confirmAction(
      isActive
        ? {
            title: 'Restore access?',
            message: `${user.email} will be able to use the admin area again as ${ROLE_LABELS[user.role].toLowerCase()}.`,
            confirmLabel: 'Restore',
          }
        : {
            title: 'Remove access?',
            message: `${user.email} will be signed out of the admin area and cannot make changes. Their past changes stay in the history.`,
            confirmLabel: 'Remove access',
            destructive: true,
          },
    );
    if (!confirmed) {
      return;
    }
    const saved = await action.run((api) => api.updateUser(user.id, { is_active: isActive }), {
      notice: isActive ? 'Access restored.' : 'Access removed.',
    });
    if (saved) {
      onChanged();
    }
  };

  return (
    <FormCard title={user.email}>
      {isSelf ? (
        <AppText variant="footnote" color="textSecondary">
          This is your own account. The masjid must always keep at least one active owner.
        </AppText>
      ) : null}
      <ChoiceChips label="Role" options={ROLE_OPTIONS} value={role} onChange={setRole} />
      <AppText variant="footnote" color="textSecondary">
        {ROLE_DESCRIPTIONS[role]}
      </AppText>
      <ActionFeedback action={action} />
      <AppButton label="Change role" onPress={() => void saveRole()} disabled={role === user.role} loading={action.busy} />
      <AppButton
        label={user.is_active ? 'Remove access' : 'Restore access'}
        variant={user.is_active ? 'destructive' : 'secondary'}
        onPress={() => void setActive(!user.is_active)}
        disabled={action.busy}
      />
    </FormCard>
  );
}

function NewUserForm({ onCreated }: { onCreated: () => void }) {
  const action = useAdminAction();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AdminRole>('editor');

  const create = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      action.fail('Enter a valid email address.');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      action.fail(`The temporary password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    const confirmed = await confirmAction({
      title: 'Create this admin account?',
      message: `${email.trim()} will be able to sign in as ${ROLE_LABELS[role].toLowerCase()}. Give them the temporary password privately and ask them to change it after signing in.`,
      confirmLabel: 'Create account',
    });
    if (!confirmed) {
      return;
    }
    const created = await action.run((api) => api.createUser(email.trim(), password, role), {
      notice: 'Account created. Share the temporary password privately.',
    });
    if (created) {
      setEmail('');
      setPassword('');
      setRole('editor');
      onCreated();
    }
  };

  return (
    <FormCard title="Add an admin">
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="off"
        maxLength={254}
      />
      <TextField
        label="Temporary password"
        value={password}
        onChangeText={setPassword}
        autoCapitalize="none"
        autoComplete="off"
        textContentType="none"
        maxLength={72}
        helper={`At least ${MIN_PASSWORD_LENGTH} characters. Shown here so you can pass it on; it is never shown again.`}
      />
      <ChoiceChips label="Role" options={ROLE_OPTIONS} value={role} onChange={setRole} />
      <AppText variant="footnote" color="textSecondary">
        {ROLE_DESCRIPTIONS[role]}
      </AppText>
      <ActionFeedback action={action} />
      <AppButton label="Create account" variant="secondary" onPress={() => void create()} loading={action.busy} />
    </FormCard>
  );
}

const styles = StyleSheet.create({
  note: {
    paddingHorizontal: Spacing.lg,
  },
});
