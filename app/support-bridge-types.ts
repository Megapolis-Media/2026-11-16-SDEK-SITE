export type SupportVisitor = { id: number; kind: 'guest'; name: string; email?: string | null };
export type SupportRecoveryCode = { recoveryCode: string; expiresAt: string };
export type CentralTicket = { id: number; ticketId: string; status: string; subject: string; createdAt?: string };
export type CentralMessage = { id: number; body: string; authorName: string; authorType: string; thread: 'client'; createdAt: string };
export type CentralMessages = { ticket: CentralTicket; messages: CentralMessage[]; nextCursor: number; hasMore: boolean };
