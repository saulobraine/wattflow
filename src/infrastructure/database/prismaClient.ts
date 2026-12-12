import { PrismaClient } from "@prisma/client";

declare global {
   
  var prismaGlobalInstance: PrismaClient | undefined;
}

export const prisma = globalThis.prismaGlobalInstance ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.prismaGlobalInstance = prisma;
}
