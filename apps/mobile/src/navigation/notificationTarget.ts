/**
 * Opening the screen a notification points at. Shared by the notifications list
 * and by tapped push notifications, so both always go to the same place.
 */
import { createNavigationContainerRef } from '@react-navigation/native';
import type { NotificationTarget } from '../types/models';
import type { AppNavigation, RootStackParamList } from './types';

/** The app's navigation container, for code that runs outside a screen (push taps). */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

export function openNotificationTarget(navigation: Pick<AppNavigation, 'navigate'>, target: NotificationTarget): void {
  switch (target.kind) {
    case 'post':
      return navigation.navigate('PostDetail', { postId: target.postId });
    case 'user':
      return navigation.navigate('UserProfile', { userId: target.userId });
    case 'group':
      return navigation.navigate('GroupDashboard', { groupId: target.groupId });
    case 'groupMap':
      return navigation.navigate('GroupLiveMap', { groupId: target.groupId });
    case 'activity':
      return navigation.navigate('ActivityDetail', { activityId: target.activityId });
    case 'chat':
      return navigation.navigate('Chat', { conversationId: target.conversationId });
    case 'messageRequests':
      return navigation.navigate('MessageRequests');
    case 'booking':
      return navigation.navigate('BookingDetail', { bookingId: target.bookingId });
    case 'gearOrder':
      return navigation.navigate('GearOrderDetail', { orderId: target.orderId });
    case 'myBookings':
      return navigation.navigate('MyBookings', { tab: target.tab });
  }
}
