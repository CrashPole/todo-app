package com.kuteos.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class SharedQueueTest {

    @Test
    public void ignoresBlankOrEmptyShares() {
        assertNull(SharedQueue.appendJson(null, null, null, null, "2026-12-13T18:00:00Z"));
        assertNull(SharedQueue.appendJson(null, "Title only", "   ", "", "2026-12-13T18:00:00Z"));
    }

    @Test
    public void promotesSingleStandaloneUrlFromExtraText() throws Exception {
        JSONArray out = SharedQueue.appendJson(
            null,
            "  Good Substack essay  ",
            "  https://example.substack.com/p/essay  ",
            null,
            "2026-12-13T18:00:00Z"
        );
        assertNotNull(out);
        assertEquals(1, out.length());
        JSONObject item = out.getJSONObject(0);
        assertEquals("Good Substack essay", item.getString("title"));
        assertEquals("https://example.substack.com/p/essay", item.getString("url"));
        assertFalse(item.has("text"));
    }

    @Test
    public void keepsNoteWithInlineUrlAndDropsDuplicateTitle() throws Exception {
        JSONArray out = SharedQueue.appendJson(
            null,
            "Look at this https://instagram.com/p/xyz/",
            "Look at this https://instagram.com/p/xyz/",
            null,
            "2026-12-13T18:00:00Z"
        );
        assertNotNull(out);
        JSONObject item = out.getJSONObject(0);
        assertFalse(item.has("title"));
        assertEquals("Look at this https://instagram.com/p/xyz/", item.getString("text"));
    }

    @Test
    public void capsQueueAtTwentyOldestFirst() throws Exception {
        String raw = null;
        for (int i = 1; i <= 25; i++) {
            JSONArray next = SharedQueue.appendJson(
                raw,
                null,
                "https://example.com/" + i,
                null,
                "2026-12-13T18:00:00Z"
            );
            assertNotNull(next);
            raw = next.toString();
        }
        JSONArray parsed = SharedQueue.parseJsonArray(raw);
        assertEquals(SharedQueue.LIMIT, parsed.length());
        assertEquals("https://example.com/6", parsed.getJSONObject(0).getString("url"));
        assertEquals("https://example.com/25", parsed.getJSONObject(19).getString("url"));
    }
}
