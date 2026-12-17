package br.com.pokedexchecklist.tcg;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

@CapacitorPlugin(name = "NativeCardOcr")
public class NativeCardOcrPlugin extends Plugin {
  private TextRecognizer recognizer;

  private synchronized TextRecognizer getRecognizer() {
    if (recognizer == null) {
      recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
    }
    return recognizer;
  }

  @Override
  protected void handleOnDestroy() {
    if (recognizer != null) {
      try {
        recognizer.close();
      } catch (Exception ignored) {
        // ignore close failures
      }
      recognizer = null;
    }
    super.handleOnDestroy();
  }

  @PluginMethod
  public void isAvailable(PluginCall call) {
    JSObject res = new JSObject();
    res.put("available", true);
    res.put("engine", "mlkit-latin");
    call.resolve(res);
  }

  @PluginMethod
  public void recognizeBase64(PluginCall call) {
    String rawBase64 = call.getString("base64");
    if (rawBase64 == null || rawBase64.trim().isEmpty()) {
      call.reject("Imagem base64 ausente.");
      return;
    }

    String cleanBase64 = rawBase64.trim();
    int commaIdx = cleanBase64.indexOf(',');
    if (commaIdx >= 0 && cleanBase64.substring(0, commaIdx).contains("base64")) {
      cleanBase64 = cleanBase64.substring(commaIdx + 1);
    }

    byte[] decoded;
    try {
      decoded = Base64.decode(cleanBase64, Base64.DEFAULT);
    } catch (IllegalArgumentException e) {
      call.reject("Base64 inválido.", e);
      return;
    }

    final Bitmap bitmap = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
    if (bitmap == null || bitmap.getWidth() <= 0 || bitmap.getHeight() <= 0) {
      call.reject("Não foi possível decodificar a imagem.");
      return;
    }

    final int imgW = bitmap.getWidth();
    final int imgH = bitmap.getHeight();
    InputImage image = InputImage.fromBitmap(bitmap, 0);

    getRecognizer()
      .process(image)
      .addOnSuccessListener((visionText) -> {
        try {
          JSObject ret = new JSObject();
          ret.put("text", visionText.getText());
          ret.put("imageWidth", imgW);
          ret.put("imageHeight", imgH);

          JSArray lines = new JSArray();
          for (Text.TextBlock block : visionText.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
              JSObject item = new JSObject();
              item.put("text", line.getText());
              Rect box = line.getBoundingBox();
              if (box != null) {
                double left = Math.max(0d, Math.min(1d, (double) box.left / (double) imgW));
                double top = Math.max(0d, Math.min(1d, (double) box.top / (double) imgH));
                double width = Math.max(0d, Math.min(1d - left, (double) box.width() / (double) imgW));
                double height = Math.max(0d, Math.min(1d - top, (double) box.height() / (double) imgH));
                item.put("left", left);
                item.put("top", top);
                item.put("width", width);
                item.put("height", height);
              } else {
                item.put("left", 0d);
                item.put("top", 0d);
                item.put("width", 0d);
                item.put("height", 0d);
              }
              float conf = line.getConfidence();
              if (!Float.isNaN(conf)) {
                item.put("confidence", (double) conf);
              }
              lines.put(item);
            }
          }
          ret.put("lines", lines);
          call.resolve(ret);
        } finally {
          bitmap.recycle();
        }
      })
      .addOnFailureListener((e) -> {
        bitmap.recycle();
        call.reject("Falha no ML Kit OCR: " + e.getMessage(), e);
      });
  }
}
