// DataTransfer is only readable during the paste/drop event. Capture File
// objects synchronously, and use FileList if the item list is absent or empty.
const collectTransferFiles = (
  transfer: Pick<DataTransfer, 'items' | 'files'> | null | undefined
): File[] => {
  if (!transfer) return [];
  const files = Array.from(transfer.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);

  return files.length > 0 ? files : Array.from(transfer.files ?? []);
};

export { collectTransferFiles };
