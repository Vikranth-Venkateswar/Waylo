/**
 * How submitted identity and bank details get checked.
 *
 * Today there is one implementation, `manual`: an administrator reviews the
 * submission in the dashboard and marks it verified or rejected. A provider
 * that checks PAN against the tax department and the bank account by penny
 * drop (Razorpay, Cashfree, Signzy …) plugs in here: implement `submit()` to
 * call it, return `verified` / `rejected` when the answer is immediate, or
 * `pending` and resolve later from the provider's webhook.
 */
export interface KycVerifier {
  readonly name: string;
  submit(input: { userId: string; legalName: string; pan: string; bankAccountNumber: string; bankIfsc: string; bankAccountName: string }): Promise<{ status: 'pending' | 'verified' | 'rejected'; reason?: string; bankVerified?: boolean }>;
}

export const KYC_VERIFIER = Symbol('KYC_VERIFIER');

/** Leaves every submission pending for a human reviewer. */
export class ManualKycVerifier implements KycVerifier {
  readonly name = 'manual';
  async submit(): Promise<{ status: 'pending' }> {
    return { status: 'pending' };
  }
}
