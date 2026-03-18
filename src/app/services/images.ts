const getExtensionFromMime = (mime: string | undefined): string | null => {
    if (!mime) return null;
    const normalized = mime.toLowerCase();
    if (normalized === 'image/png') return 'png';
    if (normalized === 'image/jpeg' || normalized === 'image/jpg') return 'jpg';
    if (normalized === 'image/gif') return 'gif';
    return null;
};

const getMimeFromFilename = (filename: string): string | null => {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.gif')) return 'image/gif';
    return null;
};

export {getExtensionFromMime, getMimeFromFilename};
