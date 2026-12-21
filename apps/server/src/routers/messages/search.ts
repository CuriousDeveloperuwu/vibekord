import {
  getPlainTextFromHtml,
  RateLimiter,
  type TFile
} from '@sharkord/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db';
import { getChannelsForUser } from '../../db/queries/channels';
import { getSettings } from '../../db/queries/server';
import { channels, files, messageFiles, messages } from '../../db/schema';
import { attachFileToken } from '../../helpers/files-crypto';
import { invariant } from '../../utils/invariant';
import { protectedProcedure } from '../../utils/trpc';

const SEARCH_QUERY_MIN_LENGTH = 2; // minimum length for search query to prevent too broad searches
const SEARCH_QUERY_MAX_LENGTH = 24; // maximum length for search query to prevent performance issues and potential abuse
const MESSAGE_FETCH_MULTIPLIER = 4; // multiplier to fetch more messages than requested to account for filtering after fetching from the database
const MAX_MESSAGE_FETCH_LIMIT = 100; // absolute maximum number of messages to fetch from the database before filtering, to prevent performance issues

const MESSAGES_LIMIT = 25;
const FILES_LIMIT = 25;
const INDEX_CANDIDATE_LIMIT = 512;

const GLOB_SPECIAL_CHARS = new Set(['*', '?', '[']);

const buildCaseInsensitiveGlob = (value: string) => {
  let pattern = '';

  for (const char of value) {
    const upper = char.toUpperCase();

    if (upper !== char && [...upper].length === 1) {
      pattern += `[${char}${upper}]`;
    } else if (GLOB_SPECIAL_CHARS.has(char)) {
      pattern += `[${char}]`;
    } else {
      pattern += char;
    }
  }

  return `*${pattern}*`;
};

const searchMessagesRoute = protectedProcedure
  .meta({ rateLimit: RateLimiter.SEARCH })
  .input(
    z.object({
      query: z
        .string()
        .trim()
        .toLowerCase()
        .min(SEARCH_QUERY_MIN_LENGTH)
        .max(SEARCH_QUERY_MAX_LENGTH)
    })
  )
  .query(async ({ ctx, input }) => {
    const settings = await getSettings();

    invariant(settings.enableSearch, {
      code: 'FORBIDDEN',
      message: 'Search is disabled on this server'
    });

    const accessibleChannels = await getChannelsForUser(ctx.userId);

    const accessibleChannelIds = accessibleChannels
      .filter((channel) => !channel.isDm)
      .map((channel) => channel.id);

    if (accessibleChannelIds.length === 0) {
      return {
        messages: [],
        files: [],
        truncated: false
      };
    }

    const globPattern = buildCaseInsensitiveGlob(input.query);
    // use an indexed candidate set where every raw GLOB match has the same
    // ASCII trigrams. Keep the existing GLOB and visible-text checks authoritative.
    const indexedQuery = /^[a-z0-9]{3,}$/.test(input.query)
      ? `"${input.query}"`
      : undefined;
    // broad matches can be cheaper in date order with an early LIMIT than
    // materializing all matching rowids. Bound the selectivity check itself.
    const counts =
      indexedQuery === undefined
        ? undefined
        : db.get<{
            messages: number;
            files: number;
          }>(sql`
      SELECT
        (SELECT count(*) FROM (SELECT rowid FROM messages_search_trigram
          WHERE messages_search_trigram MATCH ${indexedQuery} LIMIT ${INDEX_CANDIDATE_LIMIT})) AS messages,
        (SELECT count(*) FROM (SELECT rowid FROM files_search_trigram
          WHERE files_search_trigram MATCH ${indexedQuery} LIMIT ${INDEX_CANDIDATE_LIMIT})) AS files
    `);
    const indexMessages =
      counts !== undefined && counts.messages < INDEX_CANDIDATE_LIMIT;
    const indexFiles =
      counts !== undefined && counts.files < INDEX_CANDIDATE_LIMIT;
    const messageFetchLimit = Math.min(
      MESSAGES_LIMIT * MESSAGE_FETCH_MULTIPLIER,
      MAX_MESSAGE_FETCH_LIMIT
    );

    const [messageRows, fileRows] = await Promise.all([
      db
        .select({
          message: messages,
          channelName: channels.name,
          channelIsDm: channels.isDm
        })
        .from(messages)
        .innerJoin(channels, eq(channels.id, messages.channelId))
        .where(
          and(
            inArray(messages.channelId, accessibleChannelIds),
            !indexMessages
              ? undefined
              : sql`${messages.id} IN (SELECT rowid FROM messages_search_trigram WHERE messages_search_trigram MATCH ${indexedQuery})`,
            sql`${messages.content} GLOB ${globPattern}`
          )
        )
        .orderBy(desc(messages.createdAt))
        .limit(messageFetchLimit),
      db
        .select({
          file: files,
          messageId: messages.id,
          channelId: messages.channelId,
          messageContent: messages.content,
          messageCreatedAt: messages.createdAt,
          channelName: channels.name,
          channelIsDm: channels.isDm
        })
        .from(messageFiles)
        .innerJoin(files, eq(files.id, messageFiles.fileId))
        .innerJoin(messages, eq(messages.id, messageFiles.messageId))
        .innerJoin(channels, eq(channels.id, messages.channelId))
        .where(
          and(
            inArray(messages.channelId, accessibleChannelIds),
            !indexFiles
              ? undefined
              : sql`${files.id} IN (SELECT rowid FROM files_search_trigram WHERE files_search_trigram MATCH ${indexedQuery})`,
            sql`${files.originalName} GLOB ${globPattern}`
          )
        )
        .orderBy(desc(messages.createdAt))
        .limit(FILES_LIMIT)
    ]);

    const matchedMessages: ((typeof messageRows)[number] & {
      plainContent: string;
    })[] = [];
    for (const row of messageRows) {
      const plainContent = getPlainTextFromHtml(
        row.message.content ?? ''
      ).trim();
      if (!plainContent || !plainContent.toLowerCase().includes(input.query))
        continue;
      matchedMessages.push({ ...row, plainContent });
      if (matchedMessages.length === MESSAGES_LIMIT) break;
    }

    const matchedMessageIds = matchedMessages.map((row) => row.message.id);

    const attachedFileRows =
      matchedMessageIds.length > 0
        ? await db
            .select({
              messageId: messageFiles.messageId,
              file: files
            })
            .from(messageFiles)
            .innerJoin(files, eq(files.id, messageFiles.fileId))
            .where(inArray(messageFiles.messageId, matchedMessageIds))
        : [];

    const filesByMessageId = new Map<number, TFile[]>();

    for (const row of attachedFileRows) {
      const list = filesByMessageId.get(row.messageId) ?? [];

      list.push({ ...row.file });
      filesByMessageId.set(row.messageId, list);
    }

    const matchedMessagesWithFiles = matchedMessages.map((row) => {
      const attachedFiles = filesByMessageId.get(row.message.id) ?? [];

      const preparedFiles = attachedFiles.map((file) =>
        attachFileToken(
          file,
          settings.storageSignedUrlsEnabled,
          settings.storageSignedUrlsTtlSeconds
        )
      );

      return {
        ...row.message,
        channelName: row.channelName,
        channelIsDm: row.channelIsDm,
        plainContent: row.plainContent,
        files: preparedFiles,
        reactions: []
      };
    });

    const matchedFiles = fileRows.map((row) => {
      const file = attachFileToken(
        row.file,
        settings.storageSignedUrlsEnabled,
        settings.storageSignedUrlsTtlSeconds
      );

      return {
        file,
        messageId: row.messageId,
        channelId: row.channelId,
        messageContent: row.messageContent,
        messageCreatedAt: row.messageCreatedAt,
        channelName: row.channelName,
        channelIsDm: row.channelIsDm
      };
    });

    const truncated =
      messageRows.length >= messageFetchLimit ||
      fileRows.length >= FILES_LIMIT ||
      matchedMessages.length >= MESSAGES_LIMIT;

    return {
      messages: matchedMessagesWithFiles,
      files: matchedFiles,
      truncated
    };
  });

export { searchMessagesRoute };
