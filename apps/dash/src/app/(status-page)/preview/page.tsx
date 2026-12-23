import { renderPreview } from "./actions";
import { PreviewFrame } from "./preview-frame";

// The settings form shows this page in a frame and sends it what to draw. It
// needs a signed-in user (proxy.ts). The action has to come from here: that puts
// every theme's styles and client code in this page's bundle.
export default function StatusPagePreview() {
    return <PreviewFrame render={renderPreview} />;
}
