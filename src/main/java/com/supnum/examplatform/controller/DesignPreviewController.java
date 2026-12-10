package com.supnum.examplatform.controller;

import org.springframework.core.io.ClassPathResource;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.view.RedirectView;
import org.springframework.web.util.HtmlUtils;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Set;

/**
 * Dev-only preview of the Paper &amp; Ink design direction. The fragment is a
 * self-contained clickable prototype wrapped by the shared route template.
 */
@RestController
@Profile("dev")
public class DesignPreviewController {

    public static final String ROUTE = "/prototypes/2";
    public static final String ASSETS = "/prototypes/assets/**";

    private static final int DESIGN_NUMBER = 2;
    private static final String TITLE = "Paper & Ink";
    private static final String FRAGMENT = "design/path-2-paper.html";
    private static final Set<String> ALLOWED_ASSETS = Set.of("motion.min.js", "lucide.min.js");

    private final String page;

    public DesignPreviewController() throws IOException {
        String template = readResource("design/route-page.html");
        String fragment = readResource(FRAGMENT);
        if (!fragment.contains("id=\"p" + DESIGN_NUMBER + "\"")) {
            throw new IllegalStateException("Design path " + DESIGN_NUMBER + " is missing its root id");
        }
        page = template.replace("{{TITLE}}", HtmlUtils.htmlEscape(TITLE))
                .replace("{{PREVIEW}}", fragment);
    }

    @GetMapping(path = ROUTE, produces = "text/html;charset=UTF-8")
    public String preview() {
        return page;
    }

    @GetMapping("/prototypes")
    public RedirectView index() {
        return new RedirectView(ROUTE, true);
    }

    @GetMapping(path = "/prototypes/assets/{file:[A-Za-z0-9._-]+}", produces = "text/javascript;charset=UTF-8")
    public ResponseEntity<byte[]> asset(@PathVariable("file") String file) throws IOException {
        if (!ALLOWED_ASSETS.contains(file)) {
            return ResponseEntity.notFound().build();
        }
        byte[] body = new ClassPathResource("design/assets/" + file).getInputStream().readAllBytes();
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("text/javascript;charset=UTF-8"))
                .cacheControl(CacheControl.maxAge(Duration.ofHours(6)).cachePublic())
                .body(body);
    }

    private static String readResource(String path) throws IOException {
        return new ClassPathResource(path).getContentAsString(StandardCharsets.UTF_8);
    }
}
