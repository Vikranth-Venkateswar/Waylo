import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme as NavTheme } from '@react-navigation/native';
import { flushPendingPushTap } from '../services/push';
import { navigationRef } from './notificationTarget';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React, { useMemo } from 'react';
import { liveStreamingEnabled } from '../config/runtime';
import { useAuthStore } from '../stores/authStore';
import { useTheme } from '../theme';
import { TabBar } from './TabBar';
import type { RootStackParamList, TabParamList } from './types';

// Auth
import { OnboardingScreen } from '../screens/auth/OnboardingScreen';
import { SignInScreen } from '../screens/auth/SignInScreen';
import { SignUpScreen } from '../screens/auth/SignUpScreen';
// Home / social
import { CreatePostScreen } from '../screens/home/CreatePostScreen';
import { HomeScreen } from '../screens/home/HomeScreen';
import { PostDetailScreen } from '../screens/home/PostDetailScreen';
import { ReelViewerScreen } from '../screens/home/ReelViewerScreen';
import { SavedPostsScreen } from '../screens/home/SavedPostsScreen';
import { StoryViewerScreen } from '../screens/home/StoryViewerScreen';
// Explore
import { ExploreScreen } from '../screens/explore/ExploreScreen';
import { HashtagScreen } from '../screens/explore/HashtagScreen';
import { SearchScreen } from '../screens/explore/SearchScreen';
// Activity
import { ActivityDashboardScreen } from '../screens/activity/ActivityDashboardScreen';
import { ActivityDetailScreen } from '../screens/activity/ActivityDetailScreen';
import { ActivityHistoryScreen } from '../screens/activity/ActivityHistoryScreen';
import { ActivitySetupScreen } from '../screens/activity/ActivitySetupScreen';
import { AnalyticsScreen } from '../screens/activity/AnalyticsScreen';
import { JourneyReplayScreen } from '../screens/activity/JourneyReplayScreen';
import { LiveTrackingScreen } from '../screens/activity/LiveTrackingScreen';
import { PersonalRecordsScreen } from '../screens/activity/PersonalRecordsScreen';
import { StopDetailScreen } from '../screens/activity/StopDetailScreen';
// Groups / map
import { EmergencyScreen } from '../screens/group/EmergencyScreen';
import { GroupCreateScreen } from '../screens/group/GroupCreateScreen';
import { GroupDashboardScreen } from '../screens/group/GroupDashboardScreen';
import { GroupInviteScreen } from '../screens/group/GroupInviteScreen';
import { GroupListScreen } from '../screens/group/GroupListScreen';
import { GroupSummaryScreen } from '../screens/group/GroupSummaryScreen';
import { ParticipantDetailScreen } from '../screens/group/ParticipantDetailScreen';
import { GroupLiveMapScreen } from '../screens/map/GroupLiveMapScreen';
import { LiveMapScreen } from '../screens/map/LiveMapScreen';
// Explore marketplace and communities
import { CommunitiesScreen } from '../screens/communities/CommunitiesScreen';
import { CommunityCreateScreen } from '../screens/communities/CommunityCreateScreen';
import { CommunityDetailScreen } from '../screens/communities/CommunityDetailScreen';
import { EventDetailScreen } from '../screens/communities/EventDetailScreen';
import { ExperienceDetailScreen, GearDetailScreen, StayDetailScreen } from '../screens/explore/ListingDetailScreens';
import { ListingsScreen } from '../screens/explore/ListingsScreen';
// Bookings and gear orders
import { BookingConfirmationScreen } from '../screens/bookings/BookingConfirmationScreen';
import { BookingDetailScreen } from '../screens/bookings/BookingDetailScreen';
import { BookingPaymentScreen } from '../screens/bookings/BookingPaymentScreen';
import { ExperienceBookingScreen } from '../screens/bookings/ExperienceBookingScreen';
import { GearOrderDetailScreen } from '../screens/bookings/GearOrderDetailScreen';
import { GearOrderScreen } from '../screens/bookings/GearOrderScreen';
import { MyBookingsScreen } from '../screens/bookings/MyBookingsScreen';
import { StayBookingScreen } from '../screens/bookings/StayBookingScreen';
// Messages
import { ChatScreen } from '../screens/messages/ChatScreen';
import { InboxScreen } from '../screens/messages/InboxScreen';
import { MessageRequestsScreen } from '../screens/messages/MessageRequestsScreen';
import { NewMessageScreen } from '../screens/messages/NewMessageScreen';
// Profile
import { EditProfileScreen } from '../screens/profile/EditProfileScreen';
import { FollowListScreen } from '../screens/profile/FollowListScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';
// Live streaming
import { GoLiveScreen } from '../screens/live/GoLiveScreen';
import { LiveHostScreen } from '../screens/live/LiveHostScreen';
import { LiveHubScreen } from '../screens/live/LiveHubScreen';
import { LiveViewerScreen } from '../screens/live/LiveViewerScreen';
// Notifications
import { NotificationSettingsScreen } from '../screens/notifications/NotificationSettingsScreen';
import { NotificationsScreen } from '../screens/notifications/NotificationsScreen';
// Creator hub
import { CreatorHubScreen } from '../screens/creator/CreatorHubScreen';
import { KycScreen } from '../screens/creator/KycScreen';
import { LedgerScreen } from '../screens/creator/LedgerScreen';
import { PayoutsScreen } from '../screens/creator/PayoutsScreen';
import { WalletScreen } from '../screens/creator/WalletScreen';
// Subscriptions
import { MySubscriptionsScreen } from '../screens/subscriptions/MySubscriptionsScreen';
import { SubscribersScreen } from '../screens/subscriptions/SubscribersScreen';
import { SubscriptionEarningsScreen } from '../screens/subscriptions/SubscriptionEarningsScreen';
import { SubscriptionSettingsScreen } from '../screens/subscriptions/SubscriptionSettingsScreen';
// Settings
import { AboutScreen } from '../screens/settings/AboutScreen';
import { AccountSettingsScreen } from '../screens/settings/AccountSettingsScreen';
import { AppearanceScreen } from '../screens/settings/AppearanceScreen';
import { BlockedUsersScreen } from '../screens/settings/BlockedUsersScreen';
import { HelpScreen } from '../screens/settings/HelpScreen';
import { LocationInfoScreen } from '../screens/settings/LocationInfoScreen';
import { OfflineMapsScreen } from '../screens/settings/OfflineMapsScreen';
import { PrivacySettingsScreen } from '../screens/settings/PrivacySettingsScreen';
import { SecurityScreen } from '../screens/settings/SecurityScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

function MainTabs() {
  return (
    <Tab.Navigator tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Explore" component={ExploreScreen} />
      <Tab.Screen name="Journey" component={ActivityDashboardScreen} />
      <Tab.Screen name="Communities" component={CommunitiesScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const t = useTheme();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hasOnboarded = useAuthStore((s) => s.hasOnboarded);

  const navTheme = useMemo<NavTheme>(() => {
    const base = t.dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, background: t.colors.bg, card: t.colors.bg, text: t.colors.text, border: t.colors.border, primary: t.colors.accent, notification: t.colors.danger },
    };
  }, [t]);

  return (
    <NavigationContainer ref={navigationRef} theme={navTheme} onReady={flushPendingPushTap}>
      <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.colors.bg }, animation: 'slide_from_right' }}>
        {!isAuthenticated ? (
          <Stack.Group screenOptions={{ animation: 'fade' }}>
            {!hasOnboarded ? <Stack.Screen name="Onboarding" component={OnboardingScreen} /> : null}
            <Stack.Screen name="SignIn" component={SignInScreen} />
            <Stack.Screen name="SignUp" component={SignUpScreen} />
          </Stack.Group>
        ) : (
          <>
            <Stack.Screen name="Main" component={MainTabs} />

            <Stack.Screen name="PostDetail" component={PostDetailScreen} />
            <Stack.Screen name="SavedPosts" component={SavedPostsScreen} />
            <Stack.Screen name="Search" component={SearchScreen} options={{ animation: 'fade' }} />
            <Stack.Screen name="Hashtag" component={HashtagScreen} />
            <Stack.Screen name="Listings" component={ListingsScreen} />
            <Stack.Screen name="StayDetail" component={StayDetailScreen} />
            <Stack.Screen name="GearDetail" component={GearDetailScreen} />
            <Stack.Screen name="ExperienceDetail" component={ExperienceDetailScreen} />
            <Stack.Screen name="BookStay" component={StayBookingScreen} />
            <Stack.Screen name="BookExperience" component={ExperienceBookingScreen} />
            <Stack.Screen name="BookingPayment" component={BookingPaymentScreen} />
            <Stack.Screen name="BookingConfirmation" component={BookingConfirmationScreen} options={{ animation: 'fade' }} />
            <Stack.Screen name="OrderGear" component={GearOrderScreen} />
            <Stack.Screen name="MyBookings" component={MyBookingsScreen} />
            <Stack.Screen name="BookingDetail" component={BookingDetailScreen} />
            <Stack.Screen name="GearOrderDetail" component={GearOrderDetailScreen} />
            <Stack.Screen name="CommunityDetail" component={CommunityDetailScreen} />
            <Stack.Screen name="CommunityCreate" component={CommunityCreateScreen} options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="EventDetail" component={EventDetailScreen} />
            <Stack.Screen name="LiveMap" component={LiveMapScreen} />
            <Stack.Screen name="UserProfile" component={ProfileScreen} />
            <Stack.Screen name="FollowList" component={FollowListScreen} />
            <Stack.Screen name="EditProfile" component={EditProfileScreen} />

            <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} />
            <Stack.Screen name="StopDetail" component={StopDetailScreen} />
            <Stack.Screen name="JourneyReplay" component={JourneyReplayScreen} />
            <Stack.Screen name="Analytics" component={AnalyticsScreen} />
            <Stack.Screen name="PersonalRecords" component={PersonalRecordsScreen} />
            <Stack.Screen name="ActivityHistory" component={ActivityHistoryScreen} />

            <Stack.Screen name="GroupList" component={GroupListScreen} />
            <Stack.Screen name="GroupDashboard" component={GroupDashboardScreen} />
            <Stack.Screen name="GroupInvite" component={GroupInviteScreen} />
            <Stack.Screen name="GroupLiveMap" component={GroupLiveMapScreen} />
            <Stack.Screen name="ParticipantDetail" component={ParticipantDetailScreen} />
            <Stack.Screen name="GroupSummary" component={GroupSummaryScreen} />

            <Stack.Screen name="Chat" component={ChatScreen} />
            <Stack.Screen name="MessageRequests" component={MessageRequestsScreen} />

            {liveStreamingEnabled ? <Stack.Screen name="LiveHub" component={LiveHubScreen} /> : null}

            <Stack.Screen name="Notifications" component={NotificationsScreen} />
            <Stack.Screen name="NotificationSettings" component={NotificationSettingsScreen} />

            <Stack.Screen name="CreatorHub" component={CreatorHubScreen} />
            <Stack.Screen name="CreatorWallet" component={WalletScreen} />
            <Stack.Screen name="CreatorLedger" component={LedgerScreen} />
            <Stack.Screen name="CreatorKyc" component={KycScreen} />
            <Stack.Screen name="CreatorPayouts" component={PayoutsScreen} />
            <Stack.Screen name="SubscriptionSettings" component={SubscriptionSettingsScreen} />
            <Stack.Screen name="Subscribers" component={SubscribersScreen} />
            <Stack.Screen name="SubscriptionEarnings" component={SubscriptionEarningsScreen} />
            <Stack.Screen name="MySubscriptions" component={MySubscriptionsScreen} />

            <Stack.Screen name="Settings" component={SettingsScreen} />
            <Stack.Screen name="AccountSettings" component={AccountSettingsScreen} />
            <Stack.Screen name="PrivacySettings" component={PrivacySettingsScreen} />
            <Stack.Screen name="Appearance" component={AppearanceScreen} />
            <Stack.Screen name="LocationInfo" component={LocationInfoScreen} />
            <Stack.Screen name="OfflineMaps" component={OfflineMapsScreen} />
            <Stack.Screen name="BlockedUsers" component={BlockedUsersScreen} />
            <Stack.Screen name="Security" component={SecurityScreen} />
            <Stack.Screen name="Help" component={HelpScreen} />
            <Stack.Screen name="About" component={AboutScreen} />

            {/* Full-screen and modal flows */}
            <Stack.Group screenOptions={{ animation: 'slide_from_bottom' }}>
              <Stack.Screen name="CreatePost" component={CreatePostScreen} />
              <Stack.Screen name="ActivitySetup" component={ActivitySetupScreen} />
              <Stack.Screen name="GroupCreate" component={GroupCreateScreen} />
              <Stack.Screen name="NewMessage" component={NewMessageScreen} />
              <Stack.Screen name="Inbox" component={InboxScreen} />
              <Stack.Screen name="Emergency" component={EmergencyScreen} />
              {liveStreamingEnabled ? (
                <>
                  <Stack.Screen name="GoLive" component={GoLiveScreen} />
                  <Stack.Screen name="LiveHost" component={LiveHostScreen} options={{ gestureEnabled: false }} />
                  <Stack.Screen name="LiveViewer" component={LiveViewerScreen} />
                </>
              ) : null}
            </Stack.Group>
            <Stack.Group screenOptions={{ animation: 'fade' }}>
              <Stack.Screen name="StoryViewer" component={StoryViewerScreen} />
              <Stack.Screen name="ReelViewer" component={ReelViewerScreen} />
            </Stack.Group>
            <Stack.Screen name="LiveTracking" component={LiveTrackingScreen} options={{ animation: 'fade', gestureEnabled: false }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
