import { FileTextIcon, UploadCloudIcon, XIcon } from "lucide-react";
import { useCallback, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface PickedFile {
  name: string;
  size: number;
  base64: string;
}

const MAX_SIZE = 5 * 1024 * 1024; // AES-GCM + IPFS demo pipeline — keep proposals small

async function readAsBase64(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("file read failed"));
    reader.readAsDataURL(file);
  });
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

export function Dropzone({
  file,
  onFile,
  disabled,
}: {
  file: PickedFile | null;
  onFile: (file: PickedFile | null) => void;
  disabled?: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const accept = useCallback(
    async (f: File | undefined) => {
      if (!f) return;
      if (f.size > MAX_SIZE) {
        setError(`파일이 너무 큽니다 (${formatBytes(f.size)}). 5MB 이하로 올려주세요.`);
        return;
      }
      setError(null);
      onFile({ name: f.name, size: f.size, base64: await readAsBase64(f) });
    },
    [onFile],
  );

  if (file) {
    return (
      <div className="flex items-center gap-3 rounded-lg border p-3">
        <FileTextIcon className="text-muted-foreground size-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{file.name}</div>
          <div className="text-muted-foreground text-xs">{formatBytes(file.size)} — 제출 시 AES-256-GCM 암호화 후 IPFS 업로드</div>
        </div>
        <Button type="button" variant="ghost" size="icon" disabled={disabled} onClick={() => onFile(null)} aria-label="파일 제거">
          <XIcon />
        </Button>
      </div>
    );
  }

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        aria-label="제안서 파일 업로드"
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition-colors",
          dragging ? "border-primary bg-primary/5" : "hover:border-muted-foreground/50",
          disabled && "pointer-events-none opacity-50",
        )}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void accept(e.dataTransfer.files?.[0]);
        }}
      >
        <UploadCloudIcon className="text-muted-foreground size-8" />
        <div className="text-sm font-medium">제안서 파일을 끌어다 놓거나 클릭해서 선택</div>
        <div className="text-muted-foreground text-xs">PDF 등 임의 형식, 최대 5MB</div>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          disabled={disabled}
          onChange={(e) => {
            void accept(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {error && <p className="text-destructive mt-2 text-xs">{error}</p>}
    </div>
  );
}
