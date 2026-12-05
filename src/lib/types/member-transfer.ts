export const sendToMemberKind = 'sendToMemberAction';
export type MemberTransferInput = {
  sourceAccountId: string;
  recipientId: string;
  amount: string;
};
export type MemberTransferReceipt = { transactionId: string; date: string; amount: string };
export type MemberTransferOptions = {
  accounts: { id: string; name: string }[];
  recipients: { id: string; name: string }[];
  receivingAccountId: string | null;
};
