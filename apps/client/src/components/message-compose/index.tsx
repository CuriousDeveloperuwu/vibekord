import { EmojiPicker } from '@/components/emoji-picker';
import { PluginSlotRenderer } from '@/components/plugin-slot-renderer';
import type { TTiptapInputHandle } from '@/components/tiptap-input';
import { TiptapInput } from '@/components/tiptap-input';
import type { TEmojiItem } from '@/components/tiptap-input/helpers';
import { LocalStorageKey } from '@/helpers/storage';
import type { MouseEvent as ReactMouseEvent } from 'react';

import { findMissingRequiredCommandArg } from '@/components/tiptap-input/extensions/commands/helpers';
import { useChannelById } from '@/features/server/channels/hooks';
import {
  useCan,
  useChannelCan,
  useIsDirectMessageUnavailable,
  usePublicServerSettings
} from '@/features/server/hooks';
import { useFlatPluginCommands } from '@/features/server/plugins/hooks';
import { PluginComposerContext } from '@/features/server/plugins/use-plugin-composer';
import { useUploadFiles } from '@/hooks/use-upload-files';
import type { TConversation, TReplyTarget } from '@/types';
import type { TJoinedPublicUser, TTempFile } from '@sharkord/shared';
import {
  ChannelPermission,
  isEmptyMessage,
  MESSAGE_MAX_LENGTH,
  Permission,
  PluginSlot
} from '@sharkord/shared';
import { Button, cn, MEDIA_QUERY, Spinner, useMediaQuery } from '@sharkord/ui';
import type { Editor } from '@tiptap/core';
import { filesize } from 'filesize';
import { Paperclip, Plus, Reply, Send, Smile, X } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ChatInputDivider } from '../channel-view/text/chat-input-divider';
import { DEFAULT_MAX_HEIGHT_VH } from '../channel-view/text/helpers';
import { useMessageAuthorName } from '../channel-view/text/hooks/use-message-author-name';
import { PreviewFile } from '../channel-view/text/preview-file';
import { UsersTypingIndicator } from '../channel-view/text/users-typing';
import { useFileAwareHeight } from './hooks';

type TMessageComposeProps = {
  conversation: TConversation;
  message: string;
  onMessageChange: (value: string) => void;
  onSend: (
    message: string,
    files: TTempFile[],
    refreshAttachments: () => Promise<TTempFile[] | undefined>
  ) => Promise<boolean>;
  onTyping: () => void;
  typingUsers: TJoinedPublicUser[];
  inputStorageKey?: LocalStorageKey;
  inputDefaultMaxHeightVh?: number;
  replyTarget?: TReplyTarget;
  onCancelReply?: () => void;
  onArrowUp?: () => void;
  onResize?: () => void;
  scrollToBottom: () => void;
  isAtBottom: () => boolean;
  ref?: Ref<TMessageComposeHandle>;
};

type TMessageComposeHandle = {
  clearFiles: () => void;
  focus: () => void;
};

const MessageCompose = memo(
  ({
    conversation,
    message,
    onMessageChange,
    onSend,
    onTyping,
    typingUsers,
    inputStorageKey = LocalStorageKey.CHAT_INPUT_HEIGHT_VH,
    inputDefaultMaxHeightVh = DEFAULT_MAX_HEIGHT_VH,
    replyTarget,
    onCancelReply,
    onArrowUp,
    onResize,
    scrollToBottom,
    isAtBottom,
    ref
  }: TMessageComposeProps) => {
    const { channelId, parentMessageId } = conversation;
    const isThread = !!parentMessageId;

    const { t } = useTranslation(['common', 'topbar']);
    const sendingRef = useRef(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const tiptapRef = useRef<TTiptapInputHandle>(null);
    const [editor, setEditor] = useState<Editor | null>(null);
    const [sending, setSending] = useState(false);
    const can = useCan();
    const channelCan = useChannelCan(channelId);
    const channel = useChannelById(channelId);
    const publicSettings = usePublicServerSettings();
    const allPluginCommands = useFlatPluginCommands();
    const replyAuthorName = useMessageAuthorName({
      userId: replyTarget?.userId ?? 0,
      pluginId: replyTarget?.pluginId ?? ''
    });

    const isDirectMessageUnavailable = useIsDirectMessageUnavailable(channelId);

    const canSendMessages = useMemo(() => {
      return (
        can(Permission.SEND_MESSAGES) &&
        channelCan(ChannelPermission.SEND_MESSAGES) &&
        !isDirectMessageUnavailable
      );
    }, [can, channelCan, isDirectMessageUnavailable]);

    const canUploadFiles = useMemo(() => {
      const canShareFilesInDm =
        !channel?.isDm || !!publicSettings?.storageFileSharingInDirectMessages;

      return (
        can(Permission.SEND_MESSAGES) &&
        can(Permission.UPLOAD_FILES) &&
        channelCan(ChannelPermission.SEND_MESSAGES) &&
        canShareFilesInDm
      );
    }, [can, channelCan, channel, publicSettings]);

    const placeholder = useMemo(() => {
      if (isDirectMessageUnavailable) {
        return t('pluginUnavailable');
      }

      if (channel && !isThread && !channel.isDm) {
        return t('messageChannel', { name: channel.name });
      }
      return t('typeAMessage');
    }, [channel, isDirectMessageUnavailable, isThread, t]);

    const pluginCommands = useMemo(
      () => (can(Permission.USE_PLUGINS) ? allPluginCommands : undefined),
      [can, allPluginCommands]
    );

    const {
      files,
      displayItems,
      addAttachment,
      clearAttachments,
      removeFile,
      clearFiles,
      refreshFiles,
      hasPendingUploads,
      uploading,
      uploadingSize,
      uploadSpeed,
      openFileDialog,
      fileInputProps
    } = useUploadFiles(channelId, containerRef, !canSendMessages || sending);

    useFileAwareHeight({
      containerRef,
      displayItems,
      inputStorageKey,
      inputDefaultMaxHeightVh
    });

    useImperativeHandle(
      ref,
      () => ({ clearFiles, focus: () => tiptapRef.current?.focus() }),
      [clearFiles]
    );

    const handleSend = useCallback(async () => {
      if (
        (isEmptyMessage(message) && !files.length) ||
        !canSendMessages ||
        hasPendingUploads() ||
        sendingRef.current
      ) {
        return;
      }

      if (message.length > MESSAGE_MAX_LENGTH) {
        toast.error(t('messageTooLong', { max: MESSAGE_MAX_LENGTH }));

        return;
      }

      const missingArg = findMissingRequiredCommandArg(message);

      if (missingArg) {
        toast.error(t('commandArgMissing', missingArg));

        return;
      }

      setSending(true);
      sendingRef.current = true;

      let success = false;
      try {
        success = await onSend(message, files, () => refreshFiles(files));
      } finally {
        sendingRef.current = false;
        setSending(false);
      }

      if (success) {
        clearFiles();

        // if we were pinned down to the min then unpin now
        const el = containerRef.current;

        if (el?.dataset.pendingUnpinOnSend) {
          el.style.height = '';
          el.style.maxHeight = `${inputDefaultMaxHeightVh}vh`;

          delete el.dataset.pendingUnpinOnSend;
        }
      }
    }, [
      message,
      files,
      canSendMessages,
      onSend,
      clearFiles,
      refreshFiles,
      hasPendingUploads,
      containerRef,
      inputDefaultMaxHeightVh,
      t
    ]);

    const focusInputOnBackdropClick = useCallback(
      (event: ReactMouseEvent<HTMLDivElement>) => {
        if (event.target !== event.currentTarget) return;

        tiptapRef.current?.focus();
      },
      []
    );

    const insertEmoji = useCallback((emoji: TEmojiItem) => {
      tiptapRef.current?.insertEmoji(emoji);
    }, []);

    const attachments = useMemo(
      () =>
        displayItems.map(({ id, name, size, progress }) => ({
          id,
          name,
          size,
          progress
        })),
      [displayItems]
    );

    const isDesktop = useMediaQuery(MEDIA_QUERY.md);
    const [arePluginsOpen, setArePluginsOpen] = useState(false);
    const togglePlugins = useCallback(
      () => setArePluginsOpen((open) => !open),
      []
    );
    const chatPlugins = (
      <PluginSlotRenderer
        slotId={PluginSlot.CHAT_ACTIONS}
        props={conversation}
      />
    );

    const composer = useMemo(() => {
      if (!canSendMessages || sending) return null;

      return {
        ...conversation,
        editor,
        attachments,
        isUploading: uploading,
        addAttachment,
        removeAttachment: removeFile,
        clearAttachments
      };
    }, [
      canSendMessages,
      sending,
      conversation,
      editor,
      attachments,
      uploading,
      addAttachment,
      removeFile,
      clearAttachments
    ]);

    useEffect(() => {
      // focus the input when user clicks on reply
      if (replyTarget) {
        tiptapRef.current?.focus();
      }
    }, [replyTarget]);

    const wasUploadingRef = useRef(false);

    useEffect(() => {
      if (wasUploadingRef.current && !uploading) {
        tiptapRef.current?.focus();
      }

      wasUploadingRef.current = uploading;
    }, [uploading]);

    // TODO: check if this is really necessary
    useEffect(() => {
      if (!onResize) return;

      const el = containerRef.current;

      if (!el) return;

      const observer = new ResizeObserver(onResize);

      observer.observe(el);

      return () => observer.disconnect();
    }, [onResize, containerRef]);

    return (
      <PluginComposerContext.Provider value={composer}>
        <PluginSlotRenderer
          slotId={PluginSlot.COMPOSER_ABOVE}
          props={conversation}
        />
        <ChatInputDivider
          composeContainerRef={containerRef}
          scrollToBottom={scrollToBottom}
          isAtBottom={isAtBottom}
          storageKey={inputStorageKey}
          defaultMaxHeightVh={inputDefaultMaxHeightVh}
        />

        <div
          ref={containerRef}
          className="group/compose compose-container relative shrink-0 min-h-14 flex flex-col pb-[env(safe-area-inset-bottom)] bg-white/[0.03]"
        >
          <UsersTypingIndicator typingUsers={typingUsers} />

          {replyTarget && (
            <div className="flex items-center justify-between rounded-md border border-border/60 bg-secondary/40 mx-2 mt-3 px-2 py-1 text-xs">
              <div className="min-w-0 flex items-center gap-1.5 text-muted-foreground">
                <Reply className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {t('replyingTo', { username: replyAuthorName })}
                </span>
              </div>
              <Button
                size="icon"
                variant="ghost"
                className="h-6 w-6 shrink-0"
                onClick={onCancelReply}
                title={t('cancelReply')}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}

          {!isDesktop && (
            <div
              data-plugin-actions
              className={cn(
                'shrink-0 flex-wrap items-center gap-2 px-3 pt-2',
                arePluginsOpen ? 'flex empty:hidden' : 'hidden'
              )}
            >
              {chatPlugins}
            </div>
          )}

          <div
            className={`compose-scroll-row flex items-start flex-1 overflow-y-auto cursor-text${uploading ? ' bg-muted' : ''}`}
            onClick={focusInputOnBackdropClick}
          >
            <div className="sticky top-0 hidden shrink-0 pt-2 pl-2 max-md:group-has-[[data-plugin-actions]:not(:empty)]/compose:block">
              <Button
                size="icon"
                variant="ghost"
                onClick={togglePlugins}
                aria-label={t('topbar:pluginActions')}
                aria-expanded={arePluginsOpen}
              >
                <Plus
                  className={cn(
                    'h-4 w-4 transition-transform',
                    arePluginsOpen && 'rotate-45'
                  )}
                />
              </Button>
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              {uploading && (
                <div className="flex items-center gap-2 px-2 pt-2">
                  <div className="text-xs text-muted-foreground mb-1">
                    Uploading files ({filesize(uploadingSize)})
                    {uploadSpeed > 0 && ` - ${filesize(uploadSpeed)}/s`}
                  </div>
                  <Spinner size="xxs" />
                </div>
              )}
              {displayItems.length > 0 && (
                <div className="flex gap-1 flex-wrap px-4 pt-4">
                  {displayItems.map((item) => (
                    <PreviewFile
                      key={item.id}
                      item={item}
                      onRemove={item.file && !sending ? removeFile : undefined}
                    />
                  ))}
                </div>
              )}
              <TiptapInput
                ref={tiptapRef}
                editorRef={setEditor}
                value={message}
                placeholder={placeholder}
                onChange={onMessageChange}
                onSubmit={handleSend}
                onTyping={onTyping}
                onArrowUp={onArrowUp}
                disabled={uploading || !canSendMessages}
                readOnly={sending}
                commands={pluginCommands}
              />
            </div>

            <input {...fileInputProps} />
            <div className="flex items-start pr-2 pt-2 shrink-0 md:pr-4 sticky top-0">
              {isDesktop && chatPlugins}

              <EmojiPicker onEmojiSelect={insertEmoji}>
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={uploading || !canSendMessages}
                >
                  <Smile className="h-4 w-4" />
                </Button>
              </EmojiPicker>
              <Button
                size="icon"
                variant="ghost"
                disabled={uploading || !canUploadFiles}
                onClick={openFileDialog}
              >
                <Paperclip className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                onClick={handleSend}
                disabled={uploading || sending || !canSendMessages}
              >
                <Send className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </PluginComposerContext.Provider>
    );
  }
);

export { MessageCompose, type TMessageComposeHandle };
