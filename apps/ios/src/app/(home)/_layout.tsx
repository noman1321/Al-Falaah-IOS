import { Stack } from 'expo-router';

import { TabStack } from '@/components/tab-stack';

export default function HomeLayout() {
  return (
    <TabStack>
      <Stack.Screen name="index" options={{ title: 'Al-Falaah' }} />
    </TabStack>
  );
}
