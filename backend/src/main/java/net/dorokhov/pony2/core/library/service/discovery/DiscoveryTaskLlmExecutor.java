package net.dorokhov.pony2.core.library.service.discovery;

import com.github.victools.jsonschema.generator.Option;
import com.github.victools.jsonschema.generator.OptionPreset;
import com.github.victools.jsonschema.generator.SchemaGenerator;
import com.github.victools.jsonschema.generator.SchemaGeneratorConfigBuilder;
import com.github.victools.jsonschema.generator.SchemaVersion;
import com.github.victools.jsonschema.module.jackson.JacksonSchemaModule;
import com.google.common.base.Stopwatch;
import com.google.common.hash.Hashing;
import jakarta.annotation.Nullable;
import net.dorokhov.pony2.api.library.domain.DiscoveryTask;
import net.dorokhov.pony2.api.library.domain.DiscoveryCacheRegion;
import net.dorokhov.pony2.api.library.service.DiscoveryCacheService;
import net.dorokhov.pony2.api.log.service.LogService;
import net.dorokhov.pony2.common.JsonConverter;
import net.dorokhov.pony2.common.LlmJsonConverter;
import net.dorokhov.pony2.common.TextTemplate;
import net.dorokhov.pony2.core.library.service.LibraryJobSynchronizer;
import net.dorokhov.pony2.core.library.service.exception.LlmFollowUpException;
import net.dorokhov.pony2.core.library.service.exception.LlmHallucinationException;
import net.dorokhov.pony2.core.library.service.exception.LlmToolCallLimitException;
import net.dorokhov.pony2.core.llm.service.exception.LlmContextLimitException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.messages.Message;
import org.springframework.ai.chat.messages.SystemMessage;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.openai.OpenAiChatModel.ResponseFormat;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.springframework.ai.model.tool.ToolCallLimitExceededException.FINISH_REASON;

@Component
public class DiscoveryTaskLlmExecutor {

    private static final String FINISH_REASON_CONTENT_FILTER = "CONTENT_FILTER";
    private static final String METADATA_REFUSAL = "refusal";

    private final Logger logger = LoggerFactory.getLogger(getClass());

    private final DiscoveryChatClient chatClient;
    private final DiscoveryCacheService cacheService;
    private final DiscoveryTaskExchangeRecorder exchangeRecorder;
    private final LogService logService;
    private final LibraryJobSynchronizer jobSynchronizer;
    private final int retriesOnFollowUpException;
    private final int restartsOnHallucination;
    private final int retriesOnContextLimit;
    private final Duration timeout;
    private final TextTemplate collectionUserPrompt;
    private final TextTemplate formattingSystemPrompt;
    private final TextTemplate formattingUserPrompt;

    public DiscoveryTaskLlmExecutor(
            DiscoveryChatClient chatClient,
            DiscoveryCacheService cacheService,
            DiscoveryTaskExchangeRecorder exchangeRecorder,
            LogService logService,
            LibraryJobSynchronizer jobSynchronizer,
            @Value("${pony.discovery.llm.retriesOnFollowUpException:3}") int retriesOnFollowUpException,
            @Value("${pony.discovery.llm.restartsOnHallucination:3}") int restartsOnHallucination,
            @Value("${pony.discovery.llm.retriesOnContextLimit:2}") int retriesOnContextLimit,
            @Value("${pony.llm.timeout:10m}") Duration timeout,
            @Value("classpath:prompts/common-collect-user.vm")
            Resource collectionUserPrompt,
            @Value("classpath:prompts/common-format-system.vm")
            Resource formattingSystemPrompt,
            @Value("classpath:prompts/common-format-user.vm")
            Resource formattingUserPrompt
    ) throws IOException {
        if (retriesOnContextLimit < 0) {
            throw new IllegalArgumentException("Context retry count must not be negative.");
        }
        this.chatClient = chatClient;
        this.cacheService = cacheService;
        this.exchangeRecorder = exchangeRecorder;
        this.logService = logService;
        this.jobSynchronizer = jobSynchronizer;
        this.retriesOnFollowUpException = retriesOnFollowUpException;
        this.restartsOnHallucination = restartsOnHallucination;
        this.retriesOnContextLimit = retriesOnContextLimit;
        this.timeout = timeout;
        this.collectionUserPrompt = new TextTemplate(collectionUserPrompt);
        this.formattingSystemPrompt = new TextTemplate(formattingSystemPrompt);
        this.formattingUserPrompt = new TextTemplate(formattingUserPrompt);
    }

    /**
     * Gets an answer from the cache or sends the request to the model, then passes the answer to the response handler.
     * Uses responseClass to build the JSON schema that tells the model which fields to return.
     * With tools enabled, collects data first and makes a separate formatting request only if the answer
     * cannot be read as responseClass. Without tools, asks for the required JSON in one request.
     * If the handler throws LlmFollowUpException, sends the previous answer and correction instructions to the model.
     * LlmContextLimitException and LlmHallucinationException restart from the original request.
     * Each kind of retry has its own configured maximum.
     * Saves requests and received responses on the task. Caches an answer only after the handler accepts it.
     * Passing null for cacheSettings disables caching. Calls for the same task must run one at a time.
     * The caller updates the task status and saves the final result.
     */
    public <R> R call(
            DiscoveryTask task, Request request, Class<?> responseClass,
            @Nullable CacheSettings cacheSettings, Function<String, R> responseHandler
    ) {
        jobSynchronizer.interruptDiscoveryIfStopped();
        String responseSchema = responseSchema(responseClass);
        int restarts = 0;
        int contextRetries = 0;
        while (true) {
            try {
                return callWithFollowUps(task, request, responseClass, responseSchema, cacheSettings, responseHandler);
            } catch (LlmContextLimitException e) {
                if (contextRetries >= retriesOnContextLimit) {
                    throw e;
                }
                contextRetries++;
                logService.warn(logger, "Context limit reached for discovery task {}. Restarting current stage: {}/{}.",
                        task.getType(), contextRetries, retriesOnContextLimit, e);
            } catch (LlmHallucinationException e) {
                if (restarts >= restartsOnHallucination) {
                    logService.error(logger, "Model hallucination detected for discovery task {}. Restart limit exhausted: {}/{}.",
                            task.getType(), restarts, restartsOnHallucination, e);
                    throw e;
                }
                logService.warn(logger, "Model hallucination detected for discovery task {}. Restarting call chain: {}/{}.",
                        task.getType(), restarts + 1, restartsOnHallucination, e);
                restarts++;
            }
        }
    }

    private <R> R callWithFollowUps(
            DiscoveryTask task, Request request, Class<?> responseClass, String responseSchema,
            @Nullable CacheSettings cacheSettings, Function<String, R> responseHandler
    ) {
        Exchange exchange = performExchange(task, request, responseClass, responseSchema, cacheSettings);
        String response = exchange.response();
        R result;
        Request acceptedRequest = request;
        int retries = 0;
        while (true) {
            try {
                result = responseHandler.apply(response);
                break;
            } catch (LlmFollowUpException e) {
                if (retries >= retriesOnFollowUpException) {
                    logger.error("Discovery task '{}' of type {}: retry limit exhausted after {} attempts.",
                            task.getId(), task.getType(), retries + 1);
                    throw e;
                }
                logger.warn("Retrying discovery task '{}' of type {}: attempt {}/{}, retries remaining after this attempt: {}.",
                        task.getId(), task.getType(), retries + 2, retriesOnFollowUpException + 1,
                        retriesOnFollowUpException - retries - 1);
                acceptedRequest = new FollowUpRequest(acceptedRequest, response, e.getPrompt());
                response = performExchange(task, acceptedRequest, responseClass, responseSchema, null).response();
                jobSynchronizer.interruptDiscoveryIfStopped();
                retries++;
            }
        }
        jobSynchronizer.interruptDiscoveryIfStopped();
        if (cacheSettings != null && (!exchange.cacheHit() || retries > 0)) {
            cacheService.put(cacheSettings.region(), exchange.cacheKey(), cacheSettings.version(),
                    JsonConverter.toJson(new CacheEntry(withResponseSchema(acceptedRequest.rawRequest(), responseSchema), response)));
        }
        return result;
    }

    private Exchange performExchange(
            DiscoveryTask task, Request request, Class<?> responseClass, String responseSchema, @Nullable CacheSettings cacheSettings
    ) {
        jobSynchronizer.interruptDiscoveryIfStopped();

        Object rawRequest = withResponseSchema(request.rawRequest(), responseSchema);
        exchangeRecorder.startExchange(task, rawRequest);

        String key = cacheSettings != null ? cacheSettings.keyPrefix() + ":" + Hashing.sha256().hashString(
                JsonConverter.toJson(withResponseSchema(request.cacheKey(), responseSchema)), UTF_8) : null;
        Optional<String> cached = cacheSettings != null ? cacheService.get(cacheSettings.region(), key, cacheSettings.version()) : Optional.empty();
        Stopwatch stopwatch = Stopwatch.createStarted();
        String response;
        if (cached.isPresent()) {
            logger.debug("Discovery cache hit for discovery task '{}' of type {}. Region: {}, key: '{}', version: {}.",
                    task.getId(), task.getType(), cacheSettings.region(), key, cacheSettings.version());
            CacheEntry entry = JsonConverter.fromJson(cached.get(), CacheEntry.class);
            rawRequest = entry.request();
            exchangeRecorder.replaceLastRequest(task, rawRequest);
            response = entry.response();
        } else {
            Prompt prompt = request.toPrompt();
            if (logger.isDebugEnabled()) {
                logger.debug("Requesting LLM response for discovery task '{}' of type {}.\n\nRequest:\n\n{}",
                        task.getId(), task.getType(), JsonConverter.toPrettyJson(rawRequest));
            }
            try {
                response = callModel(task, prompt, responseClass, responseSchema);
            } catch (LlmContextLimitException e) {
                exchangeRecorder.completeExchange(task, null);
                throw e;
            }
        }
        jobSynchronizer.interruptDiscoveryIfStopped();

        exchangeRecorder.completeExchange(task, response);
        if (logger.isDebugEnabled()) {
            logger.debug("LLM exchange for discovery task '{}' of type {} completed in {}. Source: {}.\n\nRequest:\n\n{}\n\nResponse:\n\n{}",
                    task.getId(), task.getType(), stopwatch.elapsed(), cached.isPresent() ? "cache" : "llm",
                    JsonConverter.toPrettyJson(rawRequest), formatResponseForLog(response));
        }
        return new Exchange(response, key, cached.isPresent());
    }

    private @Nullable String callModel(
            DiscoveryTask task, Prompt prompt, Class<?> responseClass, String responseSchema
    ) {
        boolean toolsEnabled = task.getType().isToolsEnabled();
        OpenAiChatOptions.Builder optionsBuilder = OpenAiChatOptions.builder();
        if (prompt.getOptions() != null) {
            optionsBuilder.combineWith(prompt.getOptions().mutate());
        }
        optionsBuilder.timeout(timeout);
        OpenAiChatOptions.Builder collectionOptions = optionsBuilder.responseFormat(toolsEnabled
                ? ResponseFormat.builder().type(ResponseFormat.Type.TEXT).build()
                : ResponseFormat.builder().jsonSchema(responseSchema).strict(true).build());
        if (!toolsEnabled) {
            collectionOptions.toolChoice("none");
        }
        List<Message> collectionMessages = new ArrayList<>(prompt.getInstructions());
        collectionMessages.add(new UserMessage(collectionUserPrompt.render(Map.of("responseSchema", responseSchema))));
        String collectedResponse = responseContent(chatClient.call(toolsEnabled, collectionMessages, collectionOptions.clone()));
        jobSynchronizer.interruptDiscoveryIfStopped();
        if (collectedResponse == null || collectedResponse.isBlank()) {
            return collectedResponse;
        }
        if (logger.isDebugEnabled()) {
            logger.debug("LLM data collection for discovery task '{}' of type {} completed.\n\nResponse:\n\n{}",
                    task.getId(), task.getType(), formatResponseForLog(collectedResponse));
        }
        if (collectedResponse.contains("<tool_call>")) {
            throw new LlmHallucinationException("Model tool call hallucination detected in the LLM data collection response.");
        }
        if (!toolsEnabled || canParseResponse(collectedResponse, responseClass)) {
            return collectedResponse;
        }
        List<Message> formattingMessages = List.of(
                new SystemMessage(formattingSystemPrompt.render(Map.of("responseSchema", responseSchema))),
                new UserMessage(formattingUserPrompt.render(Map.of("collectedResponse", collectedResponse))));
        return responseContent(chatClient.call(true, formattingMessages,
                collectionOptions.clone().toolChoice("none")
                        .responseFormat(ResponseFormat.builder().jsonSchema(responseSchema).strict(true).build())));
    }

    private boolean canParseResponse(String response, Class<?> responseClass) {
        try {
            return LlmJsonConverter.fromJson(response, responseClass) != null;
        } catch (JacksonException e) {
            return false;
        }
    }

    private @Nullable String responseContent(@Nullable ChatResponse response) {
        Generation generation = response != null ? response.getResult() : null;
        if (generation == null) {
            return null;
        }
        String finishReason = generation.getMetadata().getFinishReason();
        if (FINISH_REASON.equals(finishReason)) {
            throw new LlmToolCallLimitException("LLM call failed with finish reason '" + finishReason + "': "
                    + generation.getOutput().getText());
        }
        if (FINISH_REASON_CONTENT_FILTER.equals(finishReason)) {
            throw new IllegalStateException("LLM call failed with finish reason '" + finishReason + "': "
                    + generation.getOutput().getText());
        }
        Object refusal = generation.getOutput().getMetadata().get(METADATA_REFUSAL);
        if (refusal instanceof String refusalMessage && !refusalMessage.isBlank()) {
            throw new IllegalStateException("LLM call refused: " + refusalMessage);
        }
        return generation.getOutput().getText();
    }

    private String responseSchema(Class<?> responseClass) {
        SchemaGeneratorConfigBuilder builder = new SchemaGeneratorConfigBuilder(SchemaVersion.DRAFT_2020_12, OptionPreset.PLAIN_JSON)
                .with(new JacksonSchemaModule())
                .with(Option.PLAIN_DEFINITION_KEYS, Option.FORBIDDEN_ADDITIONAL_PROPERTIES_BY_DEFAULT);
        builder.forFields()
                .withRequiredCheck(field -> true)
                .withNullableCheck(field -> field.getAnnotationConsideringFieldAndGetterIfSupported(Nullable.class) != null);
        builder.forMethods()
                .withRequiredCheck(method -> true)
                .withNullableCheck(method -> method.getAnnotationConsideringFieldAndGetterIfSupported(Nullable.class) != null);
        return new SchemaGenerator(builder.build()).generateSchema(responseClass).toString();
    }

    private Map<String, Object> withResponseSchema(Object requestData, String responseSchema) {
        Map<String, Object> data = new LinkedHashMap<>(JsonConverter.mapFromJson(JsonConverter.toJson(requestData), String.class, Object.class));
        data.put("responseSchema", JsonConverter.fromJson(responseSchema));
        return data;
    }

    private String formatResponseForLog(@Nullable String response) {
        if (response == null) {
            return "null";
        }
        try {
            return JsonConverter.toPrettyJson(JsonConverter.fromJson(response));
        } catch (Throwable t) {
            return response;
        }
    }

    /**
     * Provides the messages and model options to send, the data to save on the task,
     * and the inputs used to calculate the cache key.
     */
    public interface Request {
        Prompt toPrompt();

        Object rawRequest();

        /**
         * Returns the inputs that identify a cached answer.
         * These inputs must leave out the model name and server address so changing them does not invalidate the cache.
         */
        Object cacheKey();
    }

    public record CacheSettings(DiscoveryCacheRegion region, String keyPrefix, int version) {}

    private record Exchange(@Nullable String response, @Nullable String cacheKey, boolean cacheHit) {}

    private record CacheEntry(Object request, @Nullable String response) {}

    private record FollowUpRequest(Request originalRequest, @Nullable String previousResponse, String userPrompt) implements Request {

        @Override
        public FollowUpRawRequest rawRequest() {
            return new FollowUpRawRequest(originalRequest.rawRequest(), previousResponse, userPrompt);
        }

        @Override
        public Object cacheKey() {
            throw new UnsupportedOperationException("Follow-up requests are not cached.");
        }

        @Override
        public Prompt toPrompt() {
            Prompt originalPrompt = originalRequest.toPrompt();
            List<Message> messages = new ArrayList<>(originalPrompt.getInstructions());
            if (previousResponse != null && !previousResponse.isBlank()) {
                messages.add(new AssistantMessage(previousResponse));
            }
            messages.add(new UserMessage(userPrompt));
            return new Prompt(messages, originalPrompt.getOptions());
        }
    }

    private record FollowUpRawRequest(Object originalRequest, @Nullable String previousResponse, String userPrompt) {}
}
