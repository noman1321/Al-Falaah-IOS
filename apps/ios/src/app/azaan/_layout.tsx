import { Stack } from 'expo-router';

import { TabStack } from '@/components/tab-stack';

export default function AzaanLayout() {
  return (
    <TabStack>
      <Stack.Screen name="index" options={{ title: 'Azaan' }} />
    </TabStack>
  );
}
