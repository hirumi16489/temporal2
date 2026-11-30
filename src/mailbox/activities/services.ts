import {
  createMailboxServices,
  type MailboxPorts,
  type MailboxServices,
} from '../application/index';

export interface ActivityServices {
  mailbox(): MailboxServices;
}

export function bindActivityServices(createMailboxPorts: () => MailboxPorts): ActivityServices {
  let mailbox: MailboxServices | undefined;
  return {
    mailbox: () => (mailbox ??= createMailboxServices(createMailboxPorts())),
  };
}
