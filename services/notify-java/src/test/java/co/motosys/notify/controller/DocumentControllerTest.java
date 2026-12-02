package co.motosys.notify.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import org.junit.jupiter.api.Test;

class DocumentControllerTest {
    @Test
    void keepsTheOriginalExtensionAndDiscardsTheDirectory() {
        assertEquals("Póliza 2026.pdf", DocumentController.downloadName("C:\\archivos\\Póliza 2026.pdf"));
        assertEquals("foto.jpg", DocumentController.downloadName("/uploads/foto.jpg"));
    }

    @Test
    void legacyDocumentsAndEmptyNamesHaveAnHonestFallback() {
        assertEquals("documento.bin", DocumentController.downloadName(null));
        assertEquals("documento.bin", DocumentController.downloadName(".."));
    }
}
