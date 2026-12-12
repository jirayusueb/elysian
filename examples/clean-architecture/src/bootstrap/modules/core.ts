import { Registry } from "@elysian/di";
import {
  ConsoleLogger,
  CryptoIds,
  LoggerEventPublisher,
  SystemClock,
} from "../../shared/infrastructure/adapters";

// Process-agnostic ports with no resources: safe in every graph, a CLI or a worker included.
export const coreModule = new Registry()
  .class("clock", SystemClock)
  .class("ids", CryptoIds)
  .class("logger", ConsoleLogger)
  .class("eventPublisher", LoggerEventPublisher);
