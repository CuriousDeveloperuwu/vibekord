import { useChannelById } from '@/features/server/channels/hooks';
import { useCan, usePublicServerSettings } from '@/features/server/hooks';
import { collectTransferFiles } from '@/helpers/collect-transfer-files';
import { uploadFile, type TUploadProgress } from '@/helpers/upload-file';
import { isPreviewable, Permission, type TTempFile } from '@sharkord/shared';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

type TDisplayItem = {
  id: string;
  name: string;
  size: number;
  extension: string;
  previewUrl?: string;
  progress?: number;
  file?: TTempFile;
};

const useUploadFiles = (
  channelId: number,
  containerRef: RefObject<HTMLElement | null>,
  disabled: boolean = false
) => {
  const { t } = useTranslation('common');

  const [files, setFiles] = useState<TTempFile[]>([]);
  const filesRef = useRef<TTempFile[]>([]);
  // Retain original File handles, not copies of their contents, for one safe retry.
  const sourcesRef = useRef(new Map<string, File>());
  const generationRef = useRef(0);
  const uploadingRef = useRef(false);
  const hasPendingUploads = useCallback(() => uploadingRef.current, []);
  const [uploading, setUploading] = useState(false);
  const [uploadingSize, setUploadingSize] = useState(0);
  const [uploadSpeed, setUploadSpeed] = useState(0);
  const loadedPerFileRef = useRef<Record<string, number>>({});
  const totalLoadedRef = useRef(0);
  const speedSampleRef = useRef<{ time: number; loaded: number }>({
    time: 0,
    loaded: 0
  });
  const [pendingUploads, setPendingUploads] = useState<TDisplayItem[]>([]);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const previewUrlsRef = useRef<Record<string, string>>({});
  const [displayOrder, setDisplayOrder] = useState<string[]>([]);
  const pendingToFileRef = useRef<Record<string, string>>({});
  const settings = usePublicServerSettings();
  const selectedChannel = useChannelById(channelId);
  const can = useCan();

  const isDmChannel = !!selectedChannel?.isDm;

  const canShareFilesInDirectMessages =
    !isDmChannel || !!settings?.storageFileSharingInDirectMessages;

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // File mutations update filesRef synchronously; do not overwrite it on render.

  const takeAllowedFiles = useCallback(
    (filesToUpload: File[]) => {
      const maxFilesPerMessage =
        settings?.storageMaxFilesPerMessage ?? Number.MAX_SAFE_INTEGER;
      const remainingSlots = maxFilesPerMessage - filesRef.current.length;

      if (remainingSlots <= 0) {
        toast.warning(
          `Maximum attachments reached (${maxFilesPerMessage} per message).`
        );
        return [];
      }

      if (filesToUpload.length > remainingSlots) {
        const discardedCount = filesToUpload.length - remainingSlots;

        toast.warning(
          `${discardedCount} file${discardedCount > 1 ? 's were' : ' was'} ignored due to the per-message attachment limit.`
        );
      }

      return filesToUpload.slice(0, remainingSlots);
    },
    [settings?.storageMaxFilesPerMessage]
  );

  const removeFile = useCallback((id: string) => {
    sourcesRef.current.delete(id);
    filesRef.current = filesRef.current.filter((file) => file.id !== id);
    setFiles(filesRef.current);
    setDisplayOrder((prev) => prev.filter((orderId) => orderId !== id));

    const url = previewUrlsRef.current[id];

    if (url) {
      URL.revokeObjectURL(url);

      const next = { ...previewUrlsRef.current };
      delete next[id];
      previewUrlsRef.current = next;
      setPreviewUrls(next);
    }
  }, []);

  const clearFiles = useCallback(() => {
    generationRef.current += 1;
    uploadingRef.current = false;
    sourcesRef.current.clear();
    filesRef.current = [];
    for (const url of Object.values(previewUrlsRef.current)) {
      URL.revokeObjectURL(url);
    }

    previewUrlsRef.current = {};
    setFiles([]);
    setPendingUploads([]);
    setPreviewUrls({});
    setDisplayOrder([]);
    setUploading(false);
    setUploadingSize(0);
    setUploadSpeed(0);
    loadedPerFileRef.current = {};
    totalLoadedRef.current = 0;
    pendingToFileRef.current = {};
  }, []);

  useEffect(() => {
    return () => {
      generationRef.current += 1;
      sourcesRef.current.clear();
      for (const url of Object.values(previewUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  // Only called after the server explicitly rejects the whole batch in preflight.
  // Keep the draft unchanged if any replacement upload fails.
  const refreshFiles = useCallback(async (originals: TTempFile[]) => {
    const generation = generationRef.current;
    const sources = originals.map((file) => sourcesRef.current.get(file.id));
    if (!sources.every((file): file is File => file !== undefined)) return;

    const refreshed = await Promise.all(
      sources.map((file) => uploadFile(file))
    );
    if (
      generation !== generationRef.current ||
      !refreshed.every((file): file is TTempFile => file !== undefined)
    )
      return;

    const replacements = new Map(
      originals.map((file, i) => [file.id, refreshed[i].id])
    );
    sourcesRef.current = new Map(
      refreshed.map((file, i) => [file.id, sources[i]])
    );
    previewUrlsRef.current = Object.fromEntries(
      Object.entries(previewUrlsRef.current).map(([id, url]) => [
        replacements.get(id) ?? id,
        url
      ])
    );
    setPreviewUrls(previewUrlsRef.current);
    setDisplayOrder((prev) => prev.map((id) => replacements.get(id) ?? id));
    filesRef.current = refreshed;
    setFiles(refreshed);
    return refreshed;
  }, []);

  const checkUploadPermissions = useCallback(() => {
    if (disabled) return false;

    if (!settings?.storageUploadEnabled) {
      toast.warning(t('common:uploadsDisabled'));

      return false;
    }

    if (!canShareFilesInDirectMessages) {
      toast.warning(
        'File sharing in direct messages is disabled on this server.'
      );

      return false;
    }

    if (!can(Permission.UPLOAD_FILES)) {
      toast.error(t('common:noUploadPermission'));

      return false;
    }

    return true;
  }, [
    t,
    disabled,
    settings?.storageUploadEnabled,
    canShareFilesInDirectMessages,
    can
  ]);

  const openFileDialog = useCallback(() => {
    if (!checkUploadPermissions()) return;

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }, [checkUploadPermissions]);

  const processFiles = useCallback(
    async (filesToUpload: File[]) => {
      if (!filesToUpload.length || !checkUploadPermissions()) return;
      if (uploadingRef.current) {
        toast.warning(
          t('uploadInProgress', {
            defaultValue: 'Please wait for the current upload to finish.'
          })
        );
        return;
      }
      const allowed = takeAllowedFiles(filesToUpload);

      if (!allowed.length) return;

      const maxFileSize =
        settings?.storageUploadMaxFileSize ?? Number.MAX_SAFE_INTEGER;
      const withinLimit: File[] = [];

      for (const file of allowed) {
        if (file.size > maxFileSize) {
          toast.error(`"${file.name}" exceeds the maximum file size limit.`);
        } else {
          withinLimit.push(file);
        }
      }

      if (!withinLimit.length) return;

      uploadingRef.current = true;
      const generation = ++generationRef.current;
      setUploading(true);
      setUploadSpeed(0);

      speedSampleRef.current = { time: Date.now(), loaded: 0 };
      loadedPerFileRef.current = {};
      totalLoadedRef.current = 0;

      const total = withinLimit.reduce((acc, file) => acc + file.size, 0);

      setUploadingSize((size) => size + total);

      // create pending entries with preview URLs for each file
      const pendingEntries: TDisplayItem[] = withinLimit.map((file, i) => {
        const parts = file.name.split('.');
        const ext = parts.length > 1 ? `.${parts.pop()}` : '';

        return {
          id: `pending-${generation}-${i}`,
          name: file.name,
          size: file.size,
          extension: ext,
          previewUrl: isPreviewable(file)
            ? URL.createObjectURL(file)
            : undefined,
          progress: 0
        };
      });

      setPendingUploads((prev) => [...prev, ...pendingEntries]);
      setDisplayOrder((prev) => [...prev, ...pendingEntries.map((p) => p.id)]);

      // upload all files in parallel
      const uploadPromises = withinLimit.map(async (file, i) => {
        const pendingId = pendingEntries[i].id;

        const onProgress = (progress: TUploadProgress) => {
          if (generation !== generationRef.current) return;
          setPendingUploads((prev) =>
            prev.map((p) =>
              p.id === pendingId ? { ...p, progress: progress.percent } : p
            )
          );

          const prevLoaded = loadedPerFileRef.current[pendingId] ?? 0;

          loadedPerFileRef.current[pendingId] = progress.loaded;
          totalLoadedRef.current += progress.loaded - prevLoaded;

          const now = Date.now();
          const sample = speedSampleRef.current;
          const elapsed = now - sample.time;

          if (elapsed >= 500) {
            const bytesPerSec =
              ((totalLoadedRef.current - sample.loaded) / elapsed) * 1000;

            setUploadSpeed(bytesPerSec);

            speedSampleRef.current = {
              time: now,
              loaded: totalLoadedRef.current
            };
          }
        };

        const result = await uploadFile(file, { onProgress });
        if (generation !== generationRef.current) {
          const url = pendingEntries[i].previewUrl;
          if (url) URL.revokeObjectURL(url);
          return;
        }

        // remove this pending entry and immediately add completed file
        setPendingUploads((prev) => prev.filter((p) => p.id !== pendingId));

        if (!result) {
          const previewUrl = pendingEntries[i].previewUrl;

          if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
          }

          // remove from display order on failure
          setDisplayOrder((prev) => prev.filter((id) => id !== pendingId));

          return;
        }

        // transfer preview URL to the completed file
        const previewUrl = pendingEntries[i].previewUrl;

        if (previewUrl) {
          previewUrlsRef.current = {
            ...previewUrlsRef.current,
            [result.id]: previewUrl
          };
          setPreviewUrls(previewUrlsRef.current);
        }

        // swap pendingId with real fileId in display order
        pendingToFileRef.current[pendingId] = result.id;

        setDisplayOrder((prev) =>
          prev.map((id) => (id === pendingId ? result.id : id))
        );

        sourcesRef.current.set(result.id, file);
        // Update the ref immediately: a second batch must see the occupied slots.
        filesRef.current = [...filesRef.current, result];
        setFiles(filesRef.current);
      });

      await Promise.all(uploadPromises);

      if (generation !== generationRef.current) return;
      uploadingRef.current = false;
      setUploading(false);
      setUploadingSize((size) => size - total);
      setUploadSpeed(0);
      loadedPerFileRef.current = {};
      totalLoadedRef.current = 0;
    },
    [
      checkUploadPermissions,
      takeAllowedFiles,
      settings?.storageUploadMaxFileSize,
      t
    ]
  );

  const onFileDialogChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const list = event.currentTarget.files;

      if (!list || list.length === 0) return;

      await processFiles(Array.from(list));
    },
    [processFiles]
  );

  useEffect(() => {
    const container = containerRef.current;

    if (!container || !settings?.storageUploadEnabled || disabled) return;

    const handlePaste = (event: ClipboardEvent) => {
      const filesToUpload = collectTransferFiles(event.clipboardData);
      if (!filesToUpload.length) return;
      event.preventDefault();
      event.stopPropagation();
      void processFiles(filesToUpload);
    };

    const handleDrop = (event: DragEvent) => {
      const filesToUpload = collectTransferFiles(event.dataTransfer);
      if (!filesToUpload.length) return;
      event.preventDefault();
      event.stopPropagation();
      void processFiles(filesToUpload);
    };

    const handleDragOver = (event: DragEvent) => {
      event.preventDefault();
    };

    container.addEventListener('paste', handlePaste, true);
    container.addEventListener('dragover', handleDragOver);
    container.addEventListener('drop', handleDrop, true);

    return () => {
      container.removeEventListener('paste', handlePaste, true);
      container.removeEventListener('dragover', handleDragOver);
      container.removeEventListener('drop', handleDrop, true);
    };
  }, [
    checkUploadPermissions,
    settings?.storageUploadEnabled,
    disabled,
    containerRef,
    processFiles
  ]);

  const fileInputProps = useMemo(
    () => ({
      ref: fileInputRef,
      type: 'file' as const,
      multiple: true,
      onChange: onFileDialogChange,
      style: { display: 'none' }
    }),
    [onFileDialogChange]
  );

  const pendingMap = useMemo(() => {
    const map = new Map<string, TDisplayItem>();

    for (const p of pendingUploads) {
      map.set(p.id, p);
    }

    return map;
  }, [pendingUploads]);

  const filesMap = useMemo(() => {
    const map = new Map<string, TTempFile>();

    for (const f of files) {
      map.set(f.id, f);
    }

    return map;
  }, [files]);

  const displayItems: TDisplayItem[] = useMemo(() => {
    const items: TDisplayItem[] = [];

    for (const id of displayOrder) {
      const file = filesMap.get(id);

      if (file) {
        items.push({
          id: file.id,
          name: file.originalName,
          size: file.size,
          extension: file.extension,
          previewUrl: previewUrls[id],
          file
        });

        continue;
      }

      const pending = pendingMap.get(id);

      if (pending) {
        items.push(pending);
      }
    }

    return items;
  }, [displayOrder, filesMap, pendingMap, previewUrls]);

  return useMemo(
    () => ({
      files,
      displayItems,
      removeFile,
      clearFiles,
      refreshFiles,
      hasPendingUploads,
      uploading,
      uploadingSize,
      uploadSpeed,
      openFileDialog,
      fileInputProps
    }),
    [
      files,
      displayItems,
      removeFile,
      clearFiles,
      refreshFiles,
      hasPendingUploads,
      uploading,
      uploadingSize,
      uploadSpeed,
      openFileDialog,
      fileInputProps
    ]
  );
};

export { useUploadFiles, type TDisplayItem };
