import { Stack } from 'expo-router';

import { TabStack } from '@/components/tab-stack';

export default function QiblaLayout() {
  return (
    <TabStack>
      <Stack.Screen name="index" options={{ title: 'Qibla' }} />
    </TabStack>
  );
}
