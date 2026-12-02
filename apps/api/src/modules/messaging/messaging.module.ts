import { Module } from '@nestjs/common';
import { ChatController } from './chat.controller';
import { ChatRepository } from './chat.repository';
import { ChatService } from './chat.service';
import { TicketsController } from './tickets.controller';
import { TicketsRepository } from './tickets.repository';
import { TicketsService } from './tickets.service';

export const MESSAGING_CONTROLLERS = [ChatController, TicketsController];
export const MESSAGING_PROVIDERS = [ChatService, ChatRepository, TicketsService, TicketsRepository];

@Module({
  controllers: MESSAGING_CONTROLLERS,
  providers: MESSAGING_PROVIDERS,
  exports: [ChatService, TicketsService],
})
export class MessagingModule {}
