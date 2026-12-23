import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

function webVibrate(pattern: number | number[]): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore browser vibration restrictions
    }
  }
}

async function runNativeImpact(style: ImpactStyle): Promise<void> {
  try {
    await Haptics.impact({ style });
  } catch {
    // Ignore on unsupported devices
  }
}

async function runNativeNotification(type: NotificationType): Promise<void> {
  try {
    await Haptics.notification({ type });
  } catch {
    // Ignore on unsupported devices
  }
}

export const haptics = {
  /** 破境突破：清脆双击 */
  breakthrough(enabled = true): void {
    if (!enabled) return;
    if (Capacitor.isNativePlatform()) {
      void runNativeImpact(ImpactStyle.Medium).then(() => {
        window.setTimeout(() => {
          void runNativeImpact(ImpactStyle.Light);
        }, 90);
      });
    } else {
      webVibrate([24, 70, 18]);
    }
  },

  /** 战斗重伤掉血（hpDelta <= -15）：短促重震 */
  heavyDamage(enabled = true): void {
    if (!enabled) return;
    if (Capacitor.isNativePlatform()) {
      void runNativeImpact(ImpactStyle.Heavy);
    } else {
      webVibrate(45);
    }
  },

  /** 结算阁朱砂落印：沉稳单震 */
  sealStamp(enabled = true): void {
    if (!enabled) return;
    if (Capacitor.isNativePlatform()) {
      void runNativeImpact(ImpactStyle.Medium);
    } else {
      webVibrate(32);
    }
  },

  /** 解锁成就 / 开关试震：轻震 */
  achievement(enabled = true): void {
    if (!enabled) return;
    if (Capacitor.isNativePlatform()) {
      void runNativeNotification(NotificationType.Success);
    } else {
      webVibrate(16);
    }
  },

  /** 轻触反馈（如在设置中开启触感震动时预览） */
  lightTap(enabled = true): void {
    if (!enabled) return;
    if (Capacitor.isNativePlatform()) {
      void runNativeImpact(ImpactStyle.Light);
    } else {
      webVibrate(14);
    }
  },
};
