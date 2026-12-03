export type TransferListItem = {
  _id: string;
  amount: number;
  toAmount?: number;
  transferDate: string;
  description: string;
  fromAccountName: string;
  toAccountName: string;
  currency: string;
  toCurrency?: string;
  exchangeRate?: number | null;
};
