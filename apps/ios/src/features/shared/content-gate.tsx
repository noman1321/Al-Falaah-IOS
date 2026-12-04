import type { ReactNode } from 'react';

import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { StateView } from '@/components/state-view';
import { useContent } from '@/data/content-context';
import type { ContentErrorKind } from '@/data/content-source';
import type { ContentSnapshot } from '@/data/models';

const ERROR_COPY: Record<ContentErrorKind, { title: string; message: string }> = {
  offline: {
    title: "Can't reach the masjid's timetable",
    message: 'Check your connection and try again. There is no saved schedule on this iPhone yet.',
  },
  server: {
    title: 'Something went wrong',
    message: 'The schedule could not be loaded. Please try again.',
  },
  'not-configured': {
    title: 'App is not connected',
    message: "This build of the app is not connected to the masjid's online service.",
  },
};

export interface ContentGateProps {
  children: (snapshot: ContentSnapshot) => ReactNode;
}

/**
 * Handles the loading and error states shared by every content screen and
 * renders the screen body once there is content, live or cached.
 */
export function ContentGate({ children }: ContentGateProps) {
  const { snapshot, status, errorKind, isRefreshing, refresh } = useContent();

  if (snapshot) {
    return (
      <Screen onRefresh={() => void refresh()} refreshing={isRefreshing}>
        {children(snapshot)}
      </Screen>
    );
  }

  if (status === 'loading') {
    return (
      <Screen>
        <Card>
          <StateView kind="loading" title="Loading the masjid schedule" />
        </Card>
      </Screen>
    );
  }

  const copy = ERROR_COPY[errorKind ?? 'server'];
  return (
    <Screen onRefresh={() => void refresh()} refreshing={isRefreshing}>
      <Card>
        <StateView
          kind="error"
          icon={errorKind === 'offline' ? 'offline' : 'warning'}
          title={copy.title}
          message={copy.message}
          actionLabel="Try again"
          onAction={() => void refresh()}
        />
      </Card>
    </Screen>
  );
}
