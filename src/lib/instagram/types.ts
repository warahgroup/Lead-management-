export interface IgCtx {
  igUserId: string; // the shop's Instagram professional account id
  token: string;
}

export interface IgAccount {
  igUserId: string;
  username: string;
  token: string; // long-lived, about 60 days
}

export interface InstagramClient {
  /** Text up to 1,000 bytes. Returns Meta's message id. Only inside 24 hours of the customer's last message. */
  sendText(ctx: IgCtx, toIgsid: string, text: string): Promise<string>;
  /** Instagram business login: code from the redirect -> long-lived token and account. */
  exchangeCode(code: string, redirectUri: string): Promise<IgAccount>;
  /** Turns on message webhooks for the account. */
  subscribe(ctx: IgCtx): Promise<void>;
  /** Long-lived tokens last about 60 days; refresh well before. */
  refreshToken(token: string): Promise<string>;
  /** Best effort: the customer's name or username. */
  profileName(ctx: IgCtx, igsid: string): Promise<string | null>;
}

export interface IgOutboxItem {
  from: string;
  to: string;
  text: string;
  mid: string;
}
