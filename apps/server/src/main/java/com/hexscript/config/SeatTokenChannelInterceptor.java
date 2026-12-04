package com.hexscript.config;

import com.hexscript.room.RoomAccessDeniedException;
import com.hexscript.room.RoomManager;
import com.hexscript.room.SeatPrincipal;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

/**
 * Authenticates STOMP {@code CONNECT} frames via {@code X-Seat-Token} and isolates room destinations.
 */
@Component
public class SeatTokenChannelInterceptor implements ChannelInterceptor {

    public static final String SEAT_TOKEN_HEADER = "X-Seat-Token";

    private static final String USER_QUEUE_STATE = "/user/queue/state";
    private static final String USER_QUEUE_ERRORS = "/user/queue/errors";
    private static final String USER_QUEUE_EMOTES = "/user/queue/emotes";
    private static final String TOPIC_ROOMS_PREFIX = "/topic/rooms/";
    private static final String APP_ROOMS_PREFIX = "/app/rooms/";

    private final RoomManager roomManager;

    public SeatTokenChannelInterceptor(RoomManager roomManager) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) {
            return message;
        }

        return switch (accessor.getCommand()) {
            case CONNECT, STOMP -> authenticateConnect(message, accessor);
            case SUBSCRIBE -> {
                authorizeSubscribe(accessor);
                yield message;
            }
            case SEND -> {
                authorizeSend(accessor);
                yield message;
            }
            default -> message;
        };
    }

    private Message<?> authenticateConnect(Message<?> message, StompHeaderAccessor accessor) {
        String token = extractSeatToken(accessor);
        SeatPrincipal principal = roomManager.resolveSeat(token)
                .orElseThrow(() -> new RoomAccessDeniedException("Missing or invalid X-Seat-Token"));

        if (accessor.isMutable()) {
            accessor.setUser(principal);
            return message;
        }
        StompHeaderAccessor mutable = StompHeaderAccessor.wrap(message);
        mutable.setUser(principal);
        return MessageBuilder.createMessage(message.getPayload(), mutable.getMessageHeaders());
    }

    private void authorizeSubscribe(StompHeaderAccessor accessor) {
        SeatPrincipal principal = requireActiveSeatPrincipal(accessor);
        String destination = accessor.getDestination();
        if (destination == null || destination.isBlank()) {
            throw new RoomAccessDeniedException("Missing STOMP subscription destination");
        }
        if (USER_QUEUE_STATE.equals(destination)
                || USER_QUEUE_ERRORS.equals(destination)
                || USER_QUEUE_EMOTES.equals(destination)) {
            return;
        }
        if (destination.startsWith(TOPIC_ROOMS_PREFIX)) {
            String targetRoomId = extractRoomIdSegment(destination, TOPIC_ROOMS_PREFIX);
            if (!targetRoomId.isEmpty() && targetRoomId.equals(principal.roomId())) {
                return;
            }
        }
        throw new RoomAccessDeniedException("Unauthorized STOMP subscription destination: " + destination);
    }

    private void authorizeSend(StompHeaderAccessor accessor) {
        SeatPrincipal principal = requireActiveSeatPrincipal(accessor);
        String destination = accessor.getDestination();
        if (destination == null || !destination.startsWith(APP_ROOMS_PREFIX)) {
            throw new RoomAccessDeniedException("Unauthorized STOMP send destination: " + destination);
        }
        String targetRoomId = extractRoomIdSegment(destination, APP_ROOMS_PREFIX);
        if (targetRoomId.isEmpty() || !targetRoomId.equals(principal.roomId())) {
            throw new RoomAccessDeniedException("Seat token is not authorized for room destination: " + destination);
        }
        if (principal.isSpectator()) {
            String suffix = destination.substring((APP_ROOMS_PREFIX + targetRoomId).length());
            if (!"/sync".equals(suffix)) {
                throw new RoomAccessDeniedException(
                        "Spectator token cannot send commands to destination: " + destination);
            }
        }
    }

    private SeatPrincipal requireActiveSeatPrincipal(StompHeaderAccessor accessor) {
        SeatPrincipal principal = requireSeatPrincipal(accessor);
        if (roomManager.resolveSeat(principal.seatToken()).isEmpty()) {
            throw new RoomAccessDeniedException("STOMP seat token has been revoked or room closed");
        }
        return principal;
    }

    private static SeatPrincipal requireSeatPrincipal(StompHeaderAccessor accessor) {
        if (accessor.getUser() instanceof SeatPrincipal principal) {
            return principal;
        }
        throw new RoomAccessDeniedException("STOMP session is not authenticated with a valid seat token");
    }

    private static String extractSeatToken(StompHeaderAccessor accessor) {
        String direct = accessor.getFirstNativeHeader(SEAT_TOKEN_HEADER);
        if (direct != null) {
            return direct;
        }
        for (Map.Entry<String, List<String>> entry : accessor.toNativeHeaderMap().entrySet()) {
            if (SEAT_TOKEN_HEADER.equalsIgnoreCase(entry.getKey())
                    && entry.getValue() != null
                    && !entry.getValue().isEmpty()) {
                return entry.getValue().get(0);
            }
        }
        return null;
    }

    private static String extractRoomIdSegment(String destination, String prefix) {
        String rest = destination.substring(prefix.length());
        int slashIdx = rest.indexOf('/');
        String segment = slashIdx >= 0 ? rest.substring(0, slashIdx) : rest;
        return segment.trim().toUpperCase(Locale.ROOT);
    }
}
