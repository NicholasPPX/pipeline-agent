package com.pipechina.pipelineagent.util;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/**
 * 按 SSE 事件边界（空行）逐事件输出原始字节，不解析 JSON、不改动任何字段。
 * 对每个完整事件执行一次 write + flush，确保上游每产生一条 step/done 事件就立即下发，
 * 不会攒成整块再吐出；同时在跨 TCP 分片时保持字节拼接与上游完全一致。
 */
public final class SseFrameCopier {

    private final OutputStream target;
    private final ByteArrayOutputStream frame = new ByteArrayOutputStream(512);
    private final int[] tail = new int[4];
    private int tailLength = 0;

    public SseFrameCopier(OutputStream target) {
        this.target = target;
    }

    public void accept(byte[] chunk, int length) throws IOException {
        for (int i = 0; i < length; i++) {
            int b = chunk[i] & 0xFF;
            frame.write(b);
            tail[tailLength % 4] = b;
            tailLength++;
            if (endsWithLfLf() || endsWithCrLfCrLf()) {
                emitFrame();
            }
        }
    }

    public void finish() throws IOException {
        if (frame.size() > 0) {
            emitFrame();
        }
    }

    private boolean endsWithLfLf() {
        return tailLength >= 2
                && tail[(tailLength - 2) % 4] == '\n'
                && tail[(tailLength - 1) % 4] == '\n';
    }

    private boolean endsWithCrLfCrLf() {
        return tailLength >= 4
                && tail[(tailLength - 4) % 4] == '\r'
                && tail[(tailLength - 3) % 4] == '\n'
                && tail[(tailLength - 2) % 4] == '\r'
                && tail[(tailLength - 1) % 4] == '\n';
    }

    private void emitFrame() throws IOException {
        frame.writeTo(target);
        target.flush();
        frame.reset();
        tailLength = 0;
    }
}
