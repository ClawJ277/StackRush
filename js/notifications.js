/**
 * notifications.js — Capacitor Local Notifications wrapper
 *
 * Permission is requested after the 3rd game over (not on first run).
 * Uses dynamic import so it fails gracefully on web/static server.
 *
 * Notification: "오늘의 챌린지가 기다리고 있어요! 🏆" at 20:00 daily.
 */
export const Notifications = {

  /** Returns true if permission is already granted. */
  async isGranted() {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const { display } = await LocalNotifications.checkPermissions();
      return display === 'granted';
    } catch { return false; }
  },

  /**
   * Request OS permission then schedule the daily reminder if granted.
   * @returns {boolean} Whether permission was granted
   */
  async request() {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const { display } = await LocalNotifications.requestPermissions();
      if (display === 'granted') {
        await this.scheduleDaily();
        return true;
      }
      return false;
    } catch { return false; }
  },

  /** Schedule a repeating daily notification at 20:00. Safe to call multiple times. */
  async scheduleDaily() {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');

      // Cancel any existing daily notification before rescheduling
      await LocalNotifications.cancel({ notifications: [{ id: 1001 }] }).catch(() => {});

      const at = new Date();
      at.setDate(at.getDate() + 1);
      at.setHours(20, 0, 0, 0);

      await LocalNotifications.schedule({
        notifications: [{
          id:        1001,
          title:     'Stack Rush 🏆',
          body:      '오늘의 챌린지가 기다리고 있어요! 🏆',
          schedule:  { at, every: 'day', repeats: true },
          smallIcon: 'ic_notification',
          channelId: 'daily-challenge',
        }],
      });
    } catch { /* not native — silently ignore */ }
  },
};
