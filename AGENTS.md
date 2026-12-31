# Local variables

- Do not introduce local variables solely to shorten property access, even when the expression is used several times. For example, use `this.albumSongs.album` directly instead of declaring `const album = this.albumSongs.album;`.

# Java style

- Use explicit types for local variables. Do not use `var`, including in tests and try-with-resources declarations.
- Place `@Nullable` immediately before the return type on the same line (for example, `public @Nullable String method()`), rather than above the method declaration.
- For multiline Java conditions, place logical operators (`&&`, `||`) at the end of the preceding line.
- Place private methods as close as possible to their first use.

# Application properties

- Use camelCase for application property names (for example, `pony.llm.maxCallsPerTool`).
- Always prefer defining defaults directly in `@Value` expressions (for example, `@Value("${pony.llm.maxCallsPerTool:60}")`) over adding default values to `application.properties`.

# Comments

- Write all code comments, including JavaDoc, in English only.
- Use multiline JavaDoc blocks for class and method documentation. Put `/**`, the description lines prefixed with ` *`, and ` */` on separate lines; do not use single-line JavaDoc comments.
- Write meaningful JavaDoc that explains purpose, behavior, and relevant constraints rather than merely restating the class or method name.

# Jackson annotations

- Do not add Jackson annotations without a concrete serialization or deserialization requirement that is not already covered by the existing global configuration and default behavior.
- Do not force null fields into JSON when clients already support omitted fields.

# External HTTP access in backend code

- These rules apply only to backend application code written or modified in this repository.
- Use direct connections for LLM API requests through the LLM SDK transport. Do not apply `pony.proxy.url` or route LLM requests through `ProxiedHttpClientFactory`.
- Access all other external HTTP resources through `ProxiedHttpClientFactory`, which reads `pony.proxy.url`. Do not fall back to direct connections for these resources.
- For non-LLM HTTP access, do not instantiate `OkHttpClient` or `OkHttpClient.Builder` directly outside `ProxiedHttpClientFactory` in production code.
- These rules do not apply to the agent's development tools, including Git, GitHub access, shell commands, and web browsing.
- For development tools, use their own network configuration. Do not apply `pony.proxy.url` or other application proxy settings to them.

# Artifacts outside the project

- Whenever you create an artifact outside the project (for example, an image, mockup, or document), always include an explicit clickable link to it in the final response, even if the tool already displays a preview.
- For local artifacts, also provide the full absolute path so the user can copy it and open the artifact manually. Do not rely on automatic previews or attachments in the JetBrains agent interface.

# Integration tests

- Reuse the shared Spring application context provided by `IntegrationTest`.
- Do not create additional Spring contexts with test-specific properties, profiles, configurations, `@TestPropertySource`, `@DynamicPropertySource`, `@MockitoBean`, `@MockitoSpyBean`, or `@DirtiesContext`.
- Use test-local collaborators when different configuration or mocks are needed. Restore any temporarily modified shared state after each test.

# Frontend service naming

- Name fields that hold injected services after the full service class name in lower camel case. For example, use `androidFileDownloadService` for `AndroidFileDownloadService`.

# Angular component fields

- Group fields by visibility in this order: public, protected, private. Fields without a visibility modifier belong to the public group.
- Separate adjacent visibility groups with one blank line.

# Styles

- Keep each Angular component's template in its own `.html` file and reference it with `templateUrl`. If the component has local styles, put them in a separate `.scss` file and reference it with `styleUrl` or `styleUrls`.
- Prefer local component styles over changes in global stylesheets.
- Use global styles only for framework styles already customized in the global stylesheet, or when no local solution is available.
- Before adding a global rule, check whether the change can be implemented locally without bypassing style encapsulation.
- After a tap that opens another mobile screen, check that the destination does not show hover styling caused by that tap, including styling from UI libraries. Keep feedback for pressed elements.

# Mobile keyboard

- Rely on native browser and framework behavior for keyboard navigation in the mobile UI. Do not add key handlers, shortcuts, tab-order overrides, focus management, or styling specifically for keyboard navigation.
- Programmatic focus is appropriate when a text field needs to show the on-screen keyboard, for example when opening search or clearing the query to continue typing.

# Frontend markup

- Use `alt=""` on every `<img>` so fallback text does not appear while images load.
- Set `draggable="false"` on elements with custom long-press handlers to prevent native dragging from interfering with the gesture.
- Screen reader support is outside the scope of the frontend. Do not add markup or text solely for screen readers.
- Do not add explicit `aria-*` or `role` attributes in frontend templates, code, or framework options.
- Do not search the DOM for elements in frontend application code. Do not use `querySelector`, `querySelectorAll`, `getElementById`, `getElementsBy*`, or `closest`. Use Angular template references and view or content queries (`ViewChild`, `ViewChildren`, `ContentChild`, `ContentChildren`, or their signal equivalents) to access rendered elements and components.

# Frontend panels

- Use separate Angular components for full pages and modal dialogs. Each component owns its layout and navigation. Do not use optional `NgbActiveModal` to switch a component between page and modal modes.
- Open UI panels inside Angular's `NgZone`. When opening a panel from `afterNextRender()`, wrap the opening code in `NgZone.run()` so the panel's event handlers are registered inside the Angular zone.

# Browser automation

- Use only Playwright with isolated browser sessions for browser tasks. Do not use or control the user's desktop browser or personal browser profiles.
- If controlling a browser on the user's computer is necessary, first explain why Playwright is insufficient and ask for the user's permission. Proceed only after receiving explicit permission.

# Git file renames

- Use `git mv` to rename tracked files. If a file was already moved, stage both the old and new paths. Leave unrelated changes untouched.
- Verify that `git status --short` shows `R` for each renamed file that existed in `HEAD`. For a newly added file, keep only the new path in the index with status `A`.

# Git reviews in IntelliJ IDEA

- Review the full working-tree diff against `HEAD`, including relevant untracked files.
- Ignore the staged and unstaged split during reviews. Inspect the Git index separately only when the user asks about staged changes or asks you to create a commit.

# Strict scope control

- Implement exactly what the user explicitly requests.
- Do not expand the scope based on inferred intentions.
- Do not refactor unrelated code.
- Do not make unsolicited improvements, cleanups, or optimizations.
- Do not introduce abstractions or architectural changes unless requested.
- Preserve existing behavior outside the requested change.
- If you identify additional problems, report them without fixing them.
- Prefer the smallest correct diff.
- Never modify unrelated files.
- Do not interpret an opportunity for improvement as authorization to act.
