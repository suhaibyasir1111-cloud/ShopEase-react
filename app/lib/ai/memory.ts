import "server-only";

import { randomUUID } from "node:crypto";
import prisma from "@/app/lib/prisma";
import { generateGeminiText } from "./providers/gemini";

export const RECENT_MESSAGE_LIMIT = 10;
export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_SUMMARY_LENGTH = 2000;
export const MAX_OLDER_MESSAGE_BATCH = 200;

export type ChatSessionRecord = {
  id: number;
  userId: number;
  title: string | null;
  summary: string | null;
  summaryThroughMessageId: number | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ChatMessageRecord = {
  id: number;
  sessionId: number;
  role: string;
  content: string;
  requestKey: string | null;
  generationStatus: string;
  generationStartedAt: Date | null;
  generationToken?: string | null;
  replyToMessageId: number | null;
  createdAt: Date;
};

export class MemoryAccessError extends Error {
  constructor(
    readonly code: "SESSION_NOT_FOUND" | "FORBIDDEN"
  ) {
    super(code);
  }
}

export async function createSession(userId: number, title?: string) {
  const rows = await prisma.$queryRaw<ChatSessionRecord[]> `
    INSERT INTO "ChatSession" (
      "userId", "title", "createdAt", "updatedAt"
    )
    VALUES (
      ${userId}, ${title ?? null}, NOW(), NOW()
    )
    RETURNING
      "id",
      "userId",
      "title",
      "summary",
      "summaryThroughMessageId",
      "createdAt",
      "updatedAt"
  `;

  return rows[0];
}

export async function listSessions(userId: number) {
  return prisma.$queryRaw<ChatSessionRecord[]>`
    SELECT
      "id",
      "userId",
      "title",
      "summary",
      "summaryThroughMessageId",
      "createdAt",
      "updatedAt"
    FROM "ChatSession"
    WHERE "userId" = ${userId}
    ORDER BY "updatedAt" DESC
  `;
}

export async function getOwnedSession(userId: number, sessionId: number) {
  const rows = await prisma.$queryRaw<ChatSessionRecord[]>`
    SELECT
      "id",
      "userId",
      "title",
      "summary",
      "summaryThroughMessageId",
      "createdAt",
      "updatedAt"
    FROM "ChatSession"
    WHERE "id" = ${sessionId}
    LIMIT 1
  `;

  const session = rows[0];
  if (!session) {
    throw new MemoryAccessError("SESSION_NOT_FOUND");
  }
  if (session.userId !== userId) {
    throw new MemoryAccessError("FORBIDDEN");
  }

  return session;
}

export async function getSessionMessages(sessionId: number, limit = 100) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  return prisma.$queryRaw<ChatMessageRecord[]>`
    SELECT
      "id",
      "sessionId",
      "role",
      "content",
      "requestKey",
      "generationStatus",
      "generationStartedAt",
      "replyToMessageId",
      "createdAt"
    FROM "ChatMessage"
    WHERE "sessionId" = ${sessionId}
    ORDER BY "id" DESC
    LIMIT ${safeLimit}
  `.then((rows) => rows.reverse());
}

async function getRecentMessages(
  sessionId: number,
  beforeMessageId?: number
): Promise<ChatMessageRecord[]> {
  if (beforeMessageId !== undefined) {
    const rows = await prisma.$queryRaw<ChatMessageRecord[]>`
      SELECT
        "id", "sessionId", "role", "content", "requestKey",
        "generationStatus", "generationStartedAt", "replyToMessageId", "createdAt"
      FROM "ChatMessage"
      WHERE "sessionId" = ${sessionId}
        AND "id" < ${beforeMessageId}
        AND "generationStatus" = 'COMPLETED'
      ORDER BY "id" DESC
      LIMIT ${RECENT_MESSAGE_LIMIT}
    `;
    return rows.reverse();
  }

  const rows = await prisma.$queryRaw<ChatMessageRecord[]>`
    SELECT
      "id", "sessionId", "role", "content", "requestKey",
      "generationStatus", "generationStartedAt", "replyToMessageId", "createdAt"
    FROM "ChatMessage"
    WHERE "sessionId" = ${sessionId}
      AND "generationStatus" = 'COMPLETED'
    ORDER BY "id" DESC
    LIMIT ${RECENT_MESSAGE_LIMIT}
  `;
  return rows.reverse();
}

async function updateSummaryIfCurrent(
  sessionId: number,
  cursor: number | null,
  summary: string,
  throughMessageId: number
) {
  const boundedSummary = summary.slice(0, MAX_SUMMARY_LENGTH);
  const count = await prisma.$executeRaw`
    UPDATE "ChatSession"
    SET
      "summary" = ${boundedSummary},
      "summaryThroughMessageId" = ${throughMessageId},
      "updatedAt" = NOW()
    WHERE "id" = ${sessionId}
      AND "summaryThroughMessageId" IS NOT DISTINCT FROM ${cursor}
  `;
  return count;
}

async function summarizeOlderMessages(
  sessionId: number,
  session: ChatSessionRecord,
  oldestRecentMessageId: number
) {
  const cursor = session.summaryThroughMessageId;
  const olderRows = await prisma.$queryRaw<ChatMessageRecord[]>`
    SELECT
      "id", "sessionId", "role", "content", "requestKey",
      "generationStatus", "generationStartedAt", "replyToMessageId", "createdAt"
    FROM "ChatMessage"
    WHERE "sessionId" = ${sessionId}
      AND "id" < ${oldestRecentMessageId}
      AND (${cursor}::integer IS NULL OR "id" > ${cursor})
    ORDER BY "id" ASC
    LIMIT ${MAX_OLDER_MESSAGE_BATCH}
  `;

  if (olderRows.length === 0) {
    return;
  }

  const includedRows: ChatMessageRecord[] = [];
  let characterCount = 0;
  const characterBudget = 8000;

  for (const message of olderRows) {
    if (message.generationStatus !== "COMPLETED") {
      break;
    }

    const line = `${message.role === "assistant" ? "Assistant" : "User"}: ${message.content}`;
    const withSeparator = includedRows.length === 0 ? line : `\n${line}`;

    if (includedRows.length >= MAX_OLDER_MESSAGE_BATCH) {
      break;
    }
    if (characterCount + withSeparator.length > characterBudget) {
      break;
    }

    includedRows.push(message);
    characterCount += withSeparator.length;
  }

  if (includedRows.length === 0) {
    return;
  }

  const conversation = includedRows
    .map((message) => `${message.role === "assistant" ? "Assistant" : "User"}: ${message.content}`)
    .join("\n");

  const prompt = `Update an ecommerce AI conversation summary.

Preserve important product requirements, decisions, preferences, and factual details.
Do not invent facts that are not present in the conversation.
Keep the summary under ${MAX_SUMMARY_LENGTH} characters.

Existing summary:
${session.summary ?? "None."}

Older conversation to add:
${conversation}

Updated summary:`;

  let nextSummary: string;
  try {
    nextSummary = await generateGeminiText(prompt, 400);
  } catch {
    return;
  }

  const throughMessageId = includedRows[includedRows.length - 1].id;

  await updateSummaryIfCurrent(
    sessionId,
    cursor,
    nextSummary,
    throughMessageId
  );
}

export async function sendMemoryMessage(input: {
  userId: number;
  sessionId: number;
  content: string;
  requestKey?: string;
}) {
  const session = await getOwnedSession(input.userId, input.sessionId);
  const generationToken = randomUUID();

  const reservation = await prisma.$transaction(async (tx) => {
    if (input.requestKey) {
      const existing = await tx.$queryRaw<ChatMessageRecord[]>`
        SELECT
          "id", "sessionId", "role", "content", "requestKey",
          "generationStatus", "generationStartedAt", "generationToken",
          "replyToMessageId", "createdAt"
        FROM "ChatMessage"
        WHERE "sessionId" = ${input.sessionId}
          AND "requestKey" = ${input.requestKey}
        LIMIT 1
      `;

      if (existing.length > 0) {
        const userMessage = existing[0];

        const assistants = await tx.$queryRaw<ChatMessageRecord[]>`
          SELECT
            "id", "sessionId", "role", "content", "requestKey",
            "generationStatus", "generationStartedAt", "generationToken",
            "replyToMessageId", "createdAt"
          FROM "ChatMessage"
          WHERE "sessionId" = ${input.sessionId}
            AND "replyToMessageId" = ${userMessage.id}
          LIMIT 1
        `;

        if (assistants.length > 0) {
          return { kind: "duplicate" as const, session, userMessage, message: assistants[0] };
        }

        const stalePending = userMessage.generationStatus === "PENDING"
          && (!userMessage.generationStartedAt
            || userMessage.generationStartedAt.getTime() < Date.now() - 120_000);

        if (userMessage.generationStatus === "FAILED" || stalePending) {
          const reclaimed = await tx.$queryRaw<ChatMessageRecord[]>`
            UPDATE "ChatMessage"
            SET
              "generationStatus" = 'PENDING',
              "generationStartedAt" = NOW(),
              "generationToken" = ${generationToken}
            WHERE "id" = ${userMessage.id}
              AND "sessionId" = ${input.sessionId}
              AND (
                "generationStatus" = 'FAILED'
                OR (
                  "generationStatus" = 'PENDING'
                  AND (
                    "generationStartedAt" IS NULL
                    OR "generationStartedAt" < NOW() - INTERVAL '120 seconds'
                  )
                )
              )
            RETURNING
              "id", "sessionId", "role", "content", "requestKey",
              "generationStatus", "generationStartedAt", "generationToken",
              "replyToMessageId", "createdAt"
          `;

          if (reclaimed.length === 1) {
            return { kind: "new" as const, session, userMessage: reclaimed[0] };
          }
        }

        return { kind: "pending" as const, session, userMessage, message: null };
      }
    }

    const inserted = await tx.$queryRaw<ChatMessageRecord[]>`
      INSERT INTO "ChatMessage" (
        "sessionId", "role", "content", "requestKey",
        "generationStatus", "generationStartedAt", "generationToken",
        "replyToMessageId", "createdAt"
      )
      VALUES (
        ${input.sessionId}, 'user', ${input.content}, ${input.requestKey ?? null},
        'PENDING', NOW(), ${generationToken}, NULL, NOW()
      )
      ON CONFLICT ("sessionId", "requestKey") DO NOTHING
      RETURNING
        "id", "sessionId", "role", "content", "requestKey",
        "generationStatus", "generationStartedAt", "generationToken",
        "replyToMessageId", "createdAt"
    `;

    if (inserted.length > 0) {
      return { kind: "new" as const, session, userMessage: inserted[0] };
    }

    if (!input.requestKey) {
      return { kind: "new" as const, session, userMessage: null };
    }

    const existing = await tx.$queryRaw<ChatMessageRecord[]>`
      SELECT
        "id", "sessionId", "role", "content", "requestKey",
        "generationStatus", "generationStartedAt", "generationToken",
        "replyToMessageId", "createdAt"
      FROM "ChatMessage"
      WHERE "sessionId" = ${input.sessionId}
        AND "requestKey" = ${input.requestKey}
      LIMIT 1
    `;
    const existingMessage = existing[0];

    if (!existingMessage) {
      return { kind: "pending" as const, session, userMessage: null, message: null };
    }

    const assistants = await tx.$queryRaw<ChatMessageRecord[]>`
      SELECT
        "id", "sessionId", "role", "content", "requestKey",
        "generationStatus", "generationStartedAt", "generationToken",
        "replyToMessageId", "createdAt"
      FROM "ChatMessage"
      WHERE "sessionId" = ${input.sessionId}
        AND "replyToMessageId" = ${existingMessage.id}
      LIMIT 1
    `;

    if (assistants.length > 0) {
      return { kind: "duplicate" as const, session, userMessage: existingMessage, message: assistants[0] };
    }

    if (existingMessage.generationStatus === "FAILED") {
      const reclaimed = await tx.$queryRaw<ChatMessageRecord[]>`
        UPDATE "ChatMessage"
        SET
          "generationStatus" = 'PENDING',
          "generationStartedAt" = NOW(),
          "generationToken" = ${generationToken}
        WHERE "id" = ${existingMessage.id}
          AND "sessionId" = ${input.sessionId}
          AND "generationStatus" = 'FAILED'
        RETURNING
          "id", "sessionId", "role", "content", "requestKey",
          "generationStatus", "generationStartedAt", "generationToken",
          "replyToMessageId", "createdAt"
      `;
      if (reclaimed.length === 1) {
        return { kind: "new" as const, session, userMessage: reclaimed[0] };
      }
    }

    return { kind: "pending" as const, session, userMessage: existingMessage, message: null };
  });

  if (reservation.kind === "duplicate") {
    return { duplicate: true, session: reservation.session, message: reservation.message };
  }

  if (reservation.kind === "pending") {
    return { duplicate: true, session: reservation.session, message: null };
  }

  const userMessage = reservation.userMessage;
  if (!userMessage || !userMessage.generationToken) {
    throw new Error("User message reservation failed");
  }
  const ownedGenerationToken = userMessage.generationToken;

  const recent = await getRecentMessages(input.sessionId, userMessage.id);

  const oldestRecentMessageId = recent.length === RECENT_MESSAGE_LIMIT
    ? recent[0].id
    : null;

  if (oldestRecentMessageId !== null) {
    await summarizeOlderMessages(input.sessionId, session, oldestRecentMessageId);
  }

  const refreshedSession = await prisma.$queryRaw<ChatSessionRecord[]>`
    SELECT
      "id", "userId", "title", "summary", "summaryThroughMessageId",
      "createdAt", "updatedAt"
    FROM "ChatSession"
    WHERE "id" = ${input.sessionId}
    LIMIT 1
  `.then((rows) => rows[0] ?? session);

  const promptSections = [
    "You are a helpful assistant for ShopEase, an ecommerce business.",
    "Answer the user's questions clearly and preserve useful context from the conversation.",
    "Do not invent facts that are not present in the conversation.",
    refreshedSession.summary
      ? `Conversation summary:\n${refreshedSession.summary.slice(0, MAX_SUMMARY_LENGTH)}`
      : null,
    recent.length > 0
      ? `Recent conversation:\n${recent
          .map((message) => `${message.role === "assistant" ? "Assistant" : "User"}: ${message.content.slice(0, 4000)}`)
          .join("\n")}`
      : null,
    `Current user message:\n${input.content.slice(0, MAX_MESSAGE_LENGTH)}`,
  ].filter((section): section is string => Boolean(section));

  let assistantText: string;
  try {
    assistantText = await generateGeminiText(promptSections.join("\n\n"), 800);
  } catch {
    await prisma.$executeRaw`
      UPDATE "ChatMessage"
      SET "generationStatus" = 'FAILED'
      WHERE "id" = ${userMessage.id}
        AND "sessionId" = ${input.sessionId}
        AND "generationStatus" = 'PENDING'
        AND "generationToken" = ${ownedGenerationToken}
    `;
    throw new Error("Conversation provider failure");
  }

  const persisted = await prisma.$transaction(async (tx) => {
    const claimed = await tx.$queryRaw<{ id: number }[]>`
      UPDATE "ChatMessage"
      SET "generationStatus" = 'COMPLETED'
      WHERE "id" = ${userMessage.id}
        AND "sessionId" = ${input.sessionId}
        AND "generationStatus" = 'PENDING'
        AND "generationToken" = ${ownedGenerationToken}
      RETURNING "id"
    `;

    if (claimed.length === 0) {
      return false;
    }

    await tx.$queryRaw<ChatMessageRecord[]>`
      INSERT INTO "ChatMessage" (
        "sessionId", "role", "content", "requestKey",
        "generationStatus", "generationStartedAt", "generationToken",
        "replyToMessageId", "createdAt"
      )
      VALUES (
        ${input.sessionId}, 'assistant', ${assistantText.slice(0, 4000)}, NULL,
        'COMPLETED', NULL, NULL, ${userMessage.id}, NOW()
      )
      RETURNING
        "id", "sessionId", "role", "content", "requestKey",
        "generationStatus", "generationStartedAt", "generationToken",
        "replyToMessageId", "createdAt"
    `;

    await tx.$executeRaw`
      UPDATE "ChatSession"
      SET "updatedAt" = NOW()
      WHERE "id" = ${input.sessionId}
    `;

    return true;
  });

  const assistants = await prisma.$queryRaw<ChatMessageRecord[]>`
    SELECT
      "id", "sessionId", "role", "content", "requestKey",
      "generationStatus", "generationStartedAt", "replyToMessageId", "createdAt"
    FROM "ChatMessage"
    WHERE "sessionId" = ${input.sessionId}
      AND "replyToMessageId" = ${userMessage.id}
    LIMIT 1
  `;

  return {
    duplicate: !persisted,
    session: refreshedSession,
    message: assistants[0] ?? null,
    userMessage,
  };
}
