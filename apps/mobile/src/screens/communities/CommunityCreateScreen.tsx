import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ActivityIcon, Button, Chip, Header, Input, Screen, SwitchRow, Text } from '../../components';
import { useCreateCommunity } from '../../hooks/explore';
import type { ScreenProps } from '../../navigation/types';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { ActivityType } from '../../types/models';
import { ACTIVITY_TYPES, activityLabels } from '../../utils/format';

/** Start a community: name, what it is about, optional main activity, public or private. */
export function CommunityCreateScreen({ navigation }: ScreenProps<'CommunityCreate'>) {
  const t = useTheme();
  const create = useCreateCommunity();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [activityType, setActivityType] = useState<ActivityType | undefined>(undefined);
  const [isPrivate, setIsPrivate] = useState(false);

  const nameError = name.trim().length > 0 && name.trim().length < 3 ? 'At least 3 characters' : undefined;
  const valid = name.trim().length >= 3 && name.trim().length <= 60;

  const submit = () =>
    create.mutate(
      { name: name.trim(), description: description.trim(), activityType, isPrivate },
      {
        onSuccess: (c) => {
          toast(`${c.name} is live`, 'success');
          navigation.replace('CommunityDetail', { ref: c.slug || c.id });
        },
        onError: (e) => toast(errorMessage(e, 'Could not create the community. Try again.'), 'danger'),
      },
    );

  return (
    <Screen keyboard safeTop={false}>
      <Header title="Start a community" close />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg, paddingBottom: 48 }}>
        <Input label="Name" value={name} onChangeText={setName} maxLength={60} placeholder="e.g. Chennai Weekend Riders" error={nameError} icon="people-outline" />
        <Input label="About" value={description} onChangeText={setDescription} maxLength={1000} multiline placeholder="Who is it for, where do you ride or travel, how often you meet" />
        <View>
          <Text variant="micro" color="textMuted" style={{ marginBottom: 10 }}>
            Main activity (optional)
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {ACTIVITY_TYPES.map((type) => {
              const selected = activityType === type;
              return (
                <Chip
                  key={type}
                  label={activityLabels[type]}
                  selected={selected}
                  onPress={() => setActivityType(selected ? undefined : type)}
                  leading={<ActivityIcon type={type} size={15} color={selected ? t.colors.onPrimary : undefined} />}
                />
              );
            })}
          </View>
        </View>
        <SwitchRow title="Private community" subtitle="People ask to join and you approve them. Posts are visible to members only." icon="lock-closed-outline" value={isPrivate} onValueChange={setIsPrivate} />
        <Button label="Create community" size="lg" full disabled={!valid} loading={create.isPending} onPress={submit} />
      </ScrollView>
    </Screen>
  );
}
