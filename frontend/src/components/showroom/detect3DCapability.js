/**
 * Runtime WebGL2 / hardware capability probe for AutoLens Dual-Engine 3D Player.
 * Safely defaults to 360° Spin fallback on low-RAM Android phones, data-saver
 * connections, older WhatsApp WebViews, or headless/test environments without WebGL2.
 */
export function detect3DCapability() {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return { supported: false, reason: 'no_browser_env' };
    }

    const nav = typeof navigator !== 'undefined' ? navigator : {};
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
    if (conn && conn.saveData === true) {
        return { supported: false, reason: 'save_data_enabled' };
    }
    if (typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 && nav.deviceMemory < 3) {
        return { supported: false, reason: 'low_device_memory' };
    }

    let canvas;
    let gl;
    try {
        canvas = document.createElement('canvas');
        gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'default' });
    } catch {
        return { supported: false, reason: 'webgl2_error' };
    }

    if (!gl) {
        return { supported: false, reason: 'webgl2_unavailable' };
    }

    try {
        const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        if (typeof maxTexSize === 'number' && maxTexSize < 4096) {
            return { supported: false, reason: 'gpu_texture_limit' };
        }
        const loseExt = gl.getExtension('WEBGL_lose_context');
        if (loseExt) loseExt.loseContext();
    } catch {
        // Ignore probe cleanup errors
    }

    return { supported: true, reason: 'ok' };
}
