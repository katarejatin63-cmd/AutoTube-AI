import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export interface JobWorkspace {
  jobId: string;
  workDir: string;
  resolveSafe(relativeName: string): string;
  writeFile(relativeName: string, data: Buffer | string): Promise<string>;
  getPeakBytes(): Promise<number>;
  cleanup(): Promise<void>;
}

const SAFE_RELATIVE_NAME = /^[a-zA-Z0-9._-]+$/;

export async function createJobWorkspace(jobId: string): Promise<JobWorkspace> {
  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'job';
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), `autotube-render-${safeId}-`));
  const resolvedRoot = await fs.realpath(workDir);

  const resolveSafe = (relativeName: string): string => {
    if (!relativeName || !SAFE_RELATIVE_NAME.test(relativeName) || relativeName.includes('..')) {
      throw new Error(`PATH_TRAVERSAL_BLOCKED: Unsafe workspace filename "${relativeName}"`);
    }
    const target = path.resolve(resolvedRoot, relativeName);
    if (!target.startsWith(resolvedRoot + path.sep)) {
      throw new Error(`PATH_TRAVERSAL_BLOCKED: Target escapes job workspace`);
    }
    return target;
  };

  const writeFile = async (relativeName: string, data: Buffer | string): Promise<string> => {
    const target = resolveSafe(relativeName);
    await fs.writeFile(target, data);
    // Double-check written file is not a symlink escaping workspace
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink()) {
      await fs.rm(target, { force: true });
      throw new Error('SYMLINK_BLOCKED: Symbolic links are forbidden inside render workspace');
    }
    return target;
  };

  const getPeakBytes = async (): Promise<number> => {
    try {
      const entries = await fs.readdir(resolvedRoot);
      let total = 0;
      for (const name of entries) {
        const st = await fs.lstat(path.join(resolvedRoot, name)).catch(() => null);
        if (st && st.isFile()) total += st.size;
      }
      return total;
    } catch {
      return 0;
    }
  };

  const cleanup = async (): Promise<void> => {
    await fs.rm(resolvedRoot, { recursive: true, force: true }).catch(() => {});
  };

  return {
    jobId: safeId,
    workDir: resolvedRoot,
    resolveSafe,
    writeFile,
    getPeakBytes,
    cleanup
  };
}

export async function computeFileSha256(filePath: string): Promise<{ sha256: string; sizeBytes: number }> {
  const buf = await fs.readFile(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { sha256, sizeBytes: buf.byteLength };
}

export function escapeFfmpegFilterPath(filePath: string): string {
  // Safe escaping for FFmpeg filter options on Windows/Linux (drive colon & backslashes)
  return filePath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}
