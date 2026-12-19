import * as Location from 'expo-location';
import React, { useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { useTheme } from '../../theme';
import { openAppSettings, requestForeground, startBlocker } from '../../tracking/permissions';
import { describePlace, describeSearchResult, uniquePlaces, type Place } from '../../utils/places';
import { Button, PressableScale } from '../ui/Buttons';
import { Input, ListRow } from '../ui/Controls';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

const MAX_RESULTS = 4;

/**
 * Android's geocoder (used by expo-location) refuses to run until the app has
 * location permission; iOS does not need it. Asks once when the rider first
 * searches, and says whether search can go ahead.
 */
async function canSearch(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

async function nameFor(coord: Place['coord'], fallback: string, searched = false): Promise<Place> {
  const parts = await Location.reverseGeocodeAsync(coord).catch(() => []);
  return { ...(searched ? describeSearchResult(parts[0], fallback) : describePlace(parts[0], fallback)), coord };
}

/**
 * Lets the rider choose a real place: type a name or address and pick a
 * result, or (for a start point) use the phone's current position. Lookups use
 * the phone's own geocoder (Apple / Google on the device), so they cost nothing
 * and need no API key. Location permission is asked when the rider taps "Use my
 * location", and on Android also at the first search (its geocoder needs it).
 */
export function PlaceField({
  label,
  placeholder,
  value,
  onChange,
  allowCurrentLocation,
  error,
  kind,
}: {
  label: string;
  placeholder: string;
  value: Place | null;
  onChange: (place: Place | null) => void;
  allowCurrentLocation?: boolean;
  error?: string;
  kind: 'start' | 'end';
}) {
  const t = useTheme();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [busy, setBusy] = useState<'search' | 'locate' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const dot = kind === 'start' ? t.colors.success : t.colors.danger;

  const search = async () => {
    const q = query.trim();
    if (q.length < 2 || busy) return;
    setBusy('search');
    setMessage(null);
    setResults([]);
    try {
      if (!(await canSearch())) {
        setMessage('On Android, place search needs location access. Allow it for this app in Settings, then search again.');
        void openAppSettings();
        return;
      }
      const found = (await Location.geocodeAsync(q)).slice(0, MAX_RESULTS);
      const places = uniquePlaces(await Promise.all(found.map((f) => nameFor({ latitude: f.latitude, longitude: f.longitude }, q, true))));
      if (places.length === 0) setMessage('No place found. Try adding the town or city, e.g. "Nandi Hills, Karnataka".');
      setResults(places);
    } catch {
      setMessage('Could not search right now. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const locateMe = async () => {
    if (busy) return;
    setBusy('locate');
    setMessage(null);
    try {
      const r = await requestForeground();
      const blocker = startBlocker(r);
      if (blocker) {
        setMessage(blocker === 'servicesOff' ? 'Turn on Location Services to use your current position.' : 'Location access is off for this app.');
        if (blocker === 'blocked') void openAppSettings();
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const coord = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      const place = await nameFor(coord, 'My location');
      setResults([]);
      setQuery('');
      onChange(place);
    } catch {
      setMessage('Could not get your position. Try again outdoors, or search for the place instead.');
    } finally {
      setBusy(null);
    }
  };

  const choose = (place: Place) => {
    setResults([]);
    setMessage(null);
    onChange(place);
  };

  return (
    <View>
      <Text variant="label" color="textSecondary" style={{ marginBottom: 6 }}>
        {label}
      </Text>
      {value ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: dot }} />
          <View style={{ flex: 1 }}>
            <Text variant="bodyMedium" numberOfLines={1}>
              {value.name}
            </Text>
            {value.address ? (
              <Text variant="caption" color="textSecondary" numberOfLines={1}>
                {value.address}
              </Text>
            ) : null}
          </View>
          <PressableScale onPress={() => onChange(null)} hitSlop={8} accessibilityLabel={`Change ${label.toLowerCase()}`}>
            <Text variant="label" color="primary">
              Change
            </Text>
          </PressableScale>
        </View>
      ) : (
        <>
          <Input
            placeholder={placeholder}
            value={query}
            onChangeText={(v) => {
              setQuery(v);
              if (results.length) setResults([]);
            }}
            onSubmitEditing={() => void search()}
            returnKeyType="search"
            autoCorrect={false}
            icon="search"
            error={error}
            right={
              busy === 'search' ? (
                <ActivityIndicator color={t.colors.primary} />
              ) : query.trim().length >= 2 ? (
                <PressableScale onPress={() => void search()} hitSlop={8} accessibilityLabel={`Search ${label.toLowerCase()}`}>
                  <Text variant="label" color="primary">
                    Search
                  </Text>
                </PressableScale>
              ) : null
            }
          />
          {results.length > 0 ? (
            <View style={{ marginTop: 6, borderRadius: t.radius.md, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden' }}>
              {results.map((p, i) => (
                <ListRow key={`${p.coord.latitude},${p.coord.longitude},${i}`} title={p.name} subtitle={p.address || undefined} icon="location-outline" onPress={() => choose(p)} />
              ))}
            </View>
          ) : null}
          {allowCurrentLocation ? (
            <Button
              label="Use my location"
              icon="locate"
              variant="ghost"
              size="sm"
              loading={busy === 'locate'}
              onPress={() => void locateMe()}
              style={{ alignSelf: 'flex-start', marginTop: 6 }}
            />
          ) : null}
        </>
      )}
      {message ? (
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
          <Icon name="information-circle-outline" size={15} color="textMuted" />
          <Text variant="caption" color="textSecondary" style={{ flex: 1 }}>
            {message}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
