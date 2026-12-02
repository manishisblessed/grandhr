import React from 'react';
import { TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useNotificationStore } from '../../store/useNotificationStore';
import { useColors } from '../../theme/ThemeProvider';
import { Haptic } from '../../utils/haptics';

/**
 * Header bell with the unread count. Opens the stack's 'Notifications'
 * screen, so it belongs in a stack that registers one (the dashboard stacks).
 */
export default function NotificationBell() {
  const Colors = useColors();
  const navigation = useNavigation<any>();
  const unread = useNotificationStore((s) => s.unreadCount);

  return (
    <TouchableOpacity
      onPress={() => {
        Haptic.light();
        navigation.navigate('Notifications');
      }}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
      style={styles.button}
    >
      <Ionicons
        name={unread > 0 ? 'notifications' : 'notifications-outline'}
        size={22}
        color={Colors.text}
      />
      {unread > 0 && (
        <View style={[styles.badge, { backgroundColor: Colors.error, borderColor: Colors.surface }]}>
          <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { padding: 4 },
  badge: {
    position: 'absolute',
    top: -2,
    right: -6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
});
