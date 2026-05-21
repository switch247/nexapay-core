import { IsString, Length, Matches } from 'class-validator';

export const BANK_ACCOUNT_NUMBER = /^\d{6,20}$/;
export const BANK_TRANSFER_ID = /^[A-Za-z0-9._:-]{8,64}$/;
const CURRENCY = /^[A-Z]{3}$/;
const MINOR_UNITS = /^[1-9]\d{0,18}$/;

export class BankAccountParamDto {
  @Matches(BANK_ACCOUNT_NUMBER)
  accountNumber!: string;
}

export class BankTransferParamDto {
  @Matches(BANK_TRANSFER_ID)
  transferId!: string;
}

export class SubmitBankTransferDto {
  @Matches(BANK_TRANSFER_ID)
  transferId!: string;

  @Matches(BANK_ACCOUNT_NUMBER)
  debitAccount!: string;

  @Matches(BANK_ACCOUNT_NUMBER)
  creditAccount!: string;

  /** Positive integer minor units as a string; never a float. */
  @Matches(MINOR_UNITS)
  amount!: string;

  @Matches(CURRENCY)
  currency!: string;

  @IsString()
  @Length(1, 140)
  reference!: string;
}
