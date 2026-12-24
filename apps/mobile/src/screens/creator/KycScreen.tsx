import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { z } from 'zod';
import { Badge, Banner, Button, Card, Divider, EmptyState, Input, LoadingState, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { creatorKeys, useSubmitKyc } from '../../hooks/creatorQueries';
import { creatorApi, type KycInfo } from '../../services/http/creator';
import { toast } from '../../stores/toastStore';
import { SettingsPage } from '../settings/SettingsPage';
import { ConnectToServer } from './CreatorHubScreen';
import { ACCOUNT_RE, GSTIN_RE, IFSC_RE, KYC_LABEL, PAN_RE, normaliseAccount, normaliseCode } from './creatorLogic';
import { errorMessage, formatDate } from './shared';

// Format hints only, mirroring the API's patterns. The server validates again and decides.
const schema = z
  .object({
    legalName: z.string().trim().min(2, 'Enter your name as it appears on your PAN card').max(120),
    pan: z.string().transform(normaliseCode).pipe(z.string().regex(PAN_RE, 'A PAN looks like AAAPL1234C')),
    bankAccountNumber: z.string().transform(normaliseAccount).pipe(z.string().regex(ACCOUNT_RE, 'Enter 9 to 18 digits')),
    confirmAccountNumber: z.string().transform(normaliseAccount),
    bankIfsc: z.string().transform(normaliseCode).pipe(z.string().regex(IFSC_RE, 'An IFSC looks like HDFC0001234')),
    bankAccountName: z.string().trim().min(2, 'Enter the account holder name').max(120),
    gstin: z
      .string()
      .transform(normaliseCode)
      .refine((v) => v === '' || GSTIN_RE.test(v), 'A GSTIN has 15 characters, like 29AAAPL1234C1Z5'),
  })
  .refine((v) => v.bankAccountNumber === v.confirmAccountNumber, { path: ['confirmAccountNumber'], message: 'The account numbers do not match' });

type FormInput = z.input<typeof schema>;
type FormOutput = z.output<typeof schema>;

const EMPTY: FormInput = { legalName: '', pan: '', bankAccountNumber: '', confirmAccountNumber: '', bankIfsc: '', bankAccountName: '', gstin: '' };

function MaskedRow({ label, value }: { label: string; value?: string }) {
  return (
    <View style={{ flexDirection: 'row', paddingVertical: 10, gap: 12 }}>
      <Text variant="body" color="textSecondary" style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant="label" tabular style={{ flexShrink: 1, maxWidth: '60%', textAlign: 'right' }}>
        {value ?? '—'}
      </Text>
    </View>
  );
}

/** What the server holds, masked. The full PAN and account number never come back from the API. */
function Submitted({ kyc }: { kyc: KycInfo }) {
  const s = KYC_LABEL[kyc.status] ?? { label: kyc.status, tone: 'neutral' as const };
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <Text variant="title" style={{ flex: 1 }}>
          Submitted details
        </Text>
        <Badge label={s.label} tone={s.tone} />
      </View>
      {kyc.submittedAt ? (
        <Text variant="caption" color="textSecondary">
          Submitted {formatDate(kyc.submittedAt)}
          {kyc.reviewedAt ? ` · Reviewed ${formatDate(kyc.reviewedAt)}` : ''}
        </Text>
      ) : null}
      <View style={{ marginTop: 8 }}>
        <MaskedRow label="Legal name" value={kyc.legalName} />
        <Divider />
        <MaskedRow label="PAN" value={kyc.panLast4 ? `•••••• ${kyc.panLast4}` : undefined} />
        <Divider />
        <MaskedRow label="Bank account" value={kyc.bankAccountLast4 ? `•••• ${kyc.bankAccountLast4}` : undefined} />
        <Divider />
        <MaskedRow label="IFSC" value={kyc.bankIfsc} />
        <Divider />
        <MaskedRow label="Account holder" value={kyc.bankAccountName} />
        {kyc.gstin ? (
          <>
            <Divider />
            <MaskedRow label="GSTIN" value={kyc.gstin} />
          </>
        ) : null}
      </View>
    </Card>
  );
}

export function KycScreen() {
  const qc = useQueryClient();
  const kyc = useQuery({ queryKey: ['creator', 'kyc'], queryFn: creatorApi.kyc, enabled: isLiveMode });
  const submit = useSubmitKyc();
  const [editing, setEditing] = useState(false);

  const { control, handleSubmit, reset } = useForm<FormInput, unknown, FormOutput>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  // PAN and account numbers live only in this form's memory: wipe them when the screen goes away.
  useEffect(() => () => reset(EMPTY), [reset]);

  const onSubmit = (v: FormOutput) => {
    submit.mutate(
      { legalName: v.legalName, pan: v.pan, bankAccountNumber: v.bankAccountNumber, bankIfsc: v.bankIfsc, bankAccountName: v.bankAccountName, gstin: v.gstin || undefined },
      {
        onSuccess: (masked) => {
          reset(EMPTY);
          setEditing(false);
          qc.setQueryData(['creator', 'kyc'], masked);
          void qc.invalidateQueries({ queryKey: creatorKeys.status });
          toast('Details submitted for review.', 'success');
        },
        onError: (e) => toast(errorMessage(e), 'danger'),
      },
    );
  };

  if (!isLiveMode) {
    return (
      <SettingsPage title="PAN and bank details">
        <ConnectToServer what="Payout details" />
      </SettingsPage>
    );
  }
  if (kyc.isLoading) {
    return (
      <SettingsPage title="PAN and bank details">
        <LoadingState />
      </SettingsPage>
    );
  }
  if (kyc.isError || !kyc.data) {
    return (
      <SettingsPage title="PAN and bank details">
        <EmptyState icon="alert-circle-outline" title="Could not load your details" message={errorMessage(kyc.error)} action="Try again" onAction={() => void kyc.refetch()} />
      </SettingsPage>
    );
  }

  const data = kyc.data;
  const showForm = editing || data.status === 'notSubmitted';

  const field = (name: keyof FormInput, props: Partial<React.ComponentProps<typeof Input>>) => (
    <Controller
      control={control}
      name={name}
      render={({ field: f, fieldState }) => (
        <Input value={f.value} onChangeText={f.onChange} onBlur={f.onBlur} error={fieldState.error?.message} autoCorrect={false} autoComplete="off" importantForAutofill="no" {...props} />
      )}
    />
  );

  return (
    <SettingsPage title="PAN and bank details" keyboard>
      {data.status === 'rejected' ? <Banner tone="danger" title="Your details were not accepted" text={data.rejectionReason ?? 'Check them and submit again.'} /> : null}
      {data.status === 'pending' ? <Banner tone="warning" text="Your details are being reviewed. You can withdraw once they are verified." /> : null}
      {data.status === 'verified' ? <Banner tone="success" icon="checkmark-circle-outline" text="Verified. Withdrawals are sent to this bank account." /> : null}

      {data.status !== 'notSubmitted' ? <Submitted kyc={data} /> : null}

      {showForm ? (
        <View>
          <Text variant="micro" color="textMuted" style={{ marginBottom: 8, marginLeft: 4 }}>
            {data.status === 'notSubmitted' ? 'Your details' : 'New details'}
          </Text>
          <Card style={{ gap: 14 }}>
            {field('legalName', { label: 'Legal name', icon: 'person-outline', hint: 'Exactly as on your PAN card', autoCapitalize: 'words' })}
            {field('pan', { label: 'PAN', icon: 'card-outline', autoCapitalize: 'characters', maxLength: 10, hint: '10 characters, for example AAAPL1234C' })}
            {field('bankAccountNumber', { label: 'Bank account number', icon: 'business-outline', keyboardType: 'number-pad', secureTextEntry: true, maxLength: 22 })}
            {field('confirmAccountNumber', { label: 'Confirm account number', icon: 'business-outline', keyboardType: 'number-pad', maxLength: 22 })}
            {field('bankIfsc', { label: 'IFSC', icon: 'git-branch-outline', autoCapitalize: 'characters', maxLength: 11, hint: '11 characters, for example HDFC0001234' })}
            {field('bankAccountName', { label: 'Account holder name', icon: 'person-outline', autoCapitalize: 'words' })}
            {field('gstin', { label: 'GSTIN (optional)', icon: 'document-text-outline', autoCapitalize: 'characters', maxLength: 15 })}
            <Button label="Submit for verification" full onPress={handleSubmit(onSubmit)} loading={submit.isPending} />
            {editing ? (
              <Button
                label="Cancel"
                variant="ghost"
                full
                onPress={() => {
                  reset(EMPTY);
                  setEditing(false);
                }}
              />
            ) : null}
          </Card>
          <Text variant="caption" color="textMuted" style={{ marginTop: 8, marginHorizontal: 4 }}>
            Your PAN and account number are sent once over a secure connection and stored encrypted on the server. They are not saved on this device, and only the last four characters are ever shown again.
          </Text>
        </View>
      ) : (
        <View>
          <Button label="Change details" variant="secondary" full onPress={() => setEditing(true)} />
          <Text variant="caption" color="textMuted" style={{ marginTop: 8, marginHorizontal: 4 }}>
            Changing any detail sends them for verification again, and withdrawals wait until that is done. Details cannot be changed while a withdrawal is in progress.
          </Text>
        </View>
      )}
    </SettingsPage>
  );
}
