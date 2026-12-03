package com.hexscript.room;

import com.hexscript.bot.BotDifficulty;
import com.hexscript.bot.BotPersonality;
import com.hexscript.bot.BotPlanLibrary;
import com.hexscript.lang.PlanExecutor;
import com.hexscript.lang.PlanProgram;

import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

/**
 * Per-seat metadata, private script storage, persistent variable map, and execution cursor.
 */
public final class PlayerSeat {

    private final int seatIndex;
    private final boolean bot;
    private final BotDifficulty botDifficulty;
    private final BotPersonality botPersonality;
    private int lastAdaptiveRevisionTurn = -10;
    private final Map<String, Integer> variables = new HashMap<>();

    private String displayName;
    private String seatToken;
    private boolean joined;
    private boolean submittedInitialPlan;
    private String planSource = "";
    private PlanProgram compiledPlan;
    private PlanExecutor activeExecutor;
    private Integer lastExecutedLine;
    private boolean autoPlay;
    private boolean connected;
    private Long disconnectDeadlineEpochMs;
    private int consecutiveRevisionTimeouts;
    private boolean wsConnected;
    private long joinedAtEpochMs;

    private PlayerSeat(
            int seatIndex,
            boolean bot,
            BotDifficulty botDifficulty,
            BotPersonality botPersonality,
            String displayName,
            String seatToken,
            boolean joined,
            boolean submittedInitialPlan,
            String planSource,
            PlanProgram compiledPlan,
            boolean autoPlay,
            boolean connected
    ) {
        this.seatIndex = seatIndex;
        this.bot = bot;
        this.botDifficulty = botDifficulty;
        this.botPersonality = botPersonality;
        this.displayName = displayName;
        this.seatToken = seatToken;
        this.joined = joined;
        this.submittedInitialPlan = submittedInitialPlan;
        this.planSource = planSource == null ? "" : planSource;
        this.compiledPlan = compiledPlan;
        this.autoPlay = autoPlay;
        this.connected = connected;
        this.disconnectDeadlineEpochMs = null;
    }

    public static PlayerSeat humanJoined(int seatIndex, String displayName, String seatToken) {
        return humanJoined(seatIndex, displayName, seatToken, 0L);
    }

    public static PlayerSeat humanJoined(int seatIndex, String displayName, String seatToken, long joinedAtEpochMs) {
        Objects.requireNonNull(seatToken, "seatToken must not be null");
        String resolvedName = (displayName == null || displayName.isBlank())
                ? "Player " + (seatIndex + 1)
                : displayName.trim();
        PlayerSeat seat = new PlayerSeat(seatIndex, false, null, null, resolvedName, seatToken, true, false, "", null, false, true);
        seat.wsConnected = false;
        seat.joinedAtEpochMs = joinedAtEpochMs;
        return seat;
    }

    public static PlayerSeat humanPending(int seatIndex) {
        return new PlayerSeat(seatIndex, false, null, null, null, null, false, false, "", null, false, false);
    }

    public static PlayerSeat bot(int seatIndex, BotDifficulty difficulty) {
        return bot(seatIndex, difficulty, BotPersonality.BALANCED);
    }

    public static PlayerSeat bot(int seatIndex, BotDifficulty difficulty, BotPersonality personality) {
        BotDifficulty resolved = difficulty != null ? difficulty : BotDifficulty.NORMAL;
        BotPersonality resolvedPersonality = personality != null ? personality : BotPersonality.BALANCED;
        return new PlayerSeat(
                seatIndex,
                true,
                resolved,
                resolvedPersonality,
                "HexBot (" + resolved.displayLabel() + ")",
                null,
                true,
                true,
                BotPlanLibrary.planSource(resolved, resolvedPersonality),
                BotPlanLibrary.planProgram(resolved, resolvedPersonality),
                true,
                true
        );
    }

    public int seatIndex() {
        return seatIndex;
    }

    public boolean isBot() {
        return bot;
    }

    public BotDifficulty botDifficulty() {
        return botDifficulty;
    }

    public BotPersonality botPersonality() {
        return botPersonality;
    }

    public int lastAdaptiveRevisionTurn() {
        return lastAdaptiveRevisionTurn;
    }

    public void setLastAdaptiveRevisionTurn(int turn) {
        this.lastAdaptiveRevisionTurn = turn;
    }

    public String displayName() {
        return displayName;
    }

    public String seatToken() {
        return seatToken;
    }

    public boolean isJoined() {
        return joined;
    }

    public boolean hasSubmittedInitialPlan() {
        return submittedInitialPlan;
    }

    public String planSource() {
        return planSource;
    }

    public PlanProgram compiledPlan() {
        return compiledPlan;
    }

    public Map<String, Integer> variables() {
        return Map.copyOf(variables);
    }

    Map<String, Integer> mutableVariables() {
        return variables;
    }

    public PlanExecutor activeExecutor() {
        return activeExecutor;
    }

    public boolean isAutoPlay() {
        return autoPlay;
    }

    void markJoined(String displayName, String seatToken) {
        markJoined(displayName, seatToken, 0L);
    }

    void markJoined(String displayName, String seatToken, long joinedAtEpochMs) {
        this.displayName = (displayName == null || displayName.isBlank())
                ? "Player " + (seatIndex + 1)
                : displayName.trim();
        this.seatToken = Objects.requireNonNull(seatToken, "seatToken must not be null");
        this.joined = true;
        this.connected = true;
        this.wsConnected = false;
        this.joinedAtEpochMs = joinedAtEpochMs;
        this.disconnectDeadlineEpochMs = null;
    }

    public boolean isWsConnected() {
        return wsConnected;
    }

    public long joinedAtEpochMs() {
        return joinedAtEpochMs;
    }

    public boolean isConnected() {
        return connected;
    }

    public Long disconnectDeadlineEpochMs() {
        return disconnectDeadlineEpochMs;
    }

    void markConnected() {
        this.wsConnected = true;
        this.connected = true;
        this.disconnectDeadlineEpochMs = null;
    }

    void markDisconnected(long deadlineEpochMs) {
        this.connected = false;
        this.disconnectDeadlineEpochMs = deadlineEpochMs;
    }

    void clearSeatToken() {
        this.seatToken = null;
    }

    void setPlan(String source, PlanProgram program) {
        this.planSource = Objects.requireNonNull(source, "source must not be null");
        this.compiledPlan = Objects.requireNonNull(program, "program must not be null");
        this.submittedInitialPlan = true;
    }

    void setSubmittedInitialPlan(boolean submittedInitialPlan) {
        this.submittedInitialPlan = submittedInitialPlan;
    }

    void setActiveExecutor(PlanExecutor activeExecutor) {
        this.activeExecutor = activeExecutor;
    }

    public Integer lastExecutedLine() {
        return lastExecutedLine;
    }

    void setLastExecutedLine(Integer lastExecutedLine) {
        this.lastExecutedLine = lastExecutedLine;
    }

    void setAutoPlay(boolean autoPlay) {
        this.autoPlay = autoPlay;
    }

    int incrementConsecutiveRevisionTimeouts() {
        this.consecutiveRevisionTimeouts += 1;
        return this.consecutiveRevisionTimeouts;
    }

    void resetConsecutiveRevisionTimeouts() {
        this.consecutiveRevisionTimeouts = 0;
    }

    void clearDisconnectDeadline() {
        this.disconnectDeadlineEpochMs = null;
    }
}
