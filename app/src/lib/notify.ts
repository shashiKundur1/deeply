import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { planNotifications, type NotifyState } from './notifyplan';
import { getState, streakDays } from './store';

/** Mirror the pure notification plan onto the OS. Call after any relevant state change. */
export async function syncNotifications() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') return;
    const s = getState();
    const st: NotifyState = {
      schedule: s.schedule,
      practice: s.practiceReminder,
      homeworkPending: s.homework.some((h) => h.status === 'pending'),
      sessionStreak: streakDays(s),
      counselorName: 'Dr. Elena',
    };
    const plan = planNotifications(st);
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    }
    if (plan.length) {
      await LocalNotifications.schedule({
        notifications: plan.map((p) => ({
          id: p.id,
          title: p.title,
          body: p.body,
          schedule: {
            on: p.weekday != null
              ? { weekday: p.weekday, hour: p.hour, minute: p.minute }
              : { hour: p.hour, minute: p.minute },
            allowWhileIdle: true,
          },
        })),
      });
    }
  } catch {
    /* notifications are best-effort */
  }
}
