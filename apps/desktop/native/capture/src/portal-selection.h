// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "portal-selection-state.h"
#include <gio/gio.h>
#include <memory>

// OBS's linux-pipewire module uses the shared GIO session-bus connection.
// Observe its typed request/response messages without changing, replaying
// or granting portal requests. This is scoped to one staged selection.
class PortalSelection {
    using State = std::shared_ptr<PortalSelectionState>;
public:
    using Result = PortalSelectionState::Result;
    PortalSelection() {
        connection_ = g_bus_get_sync(G_BUS_TYPE_SESSION, nullptr, nullptr);
        if (!connection_) return; // Normal bounded failure path still works.
        const char* sender = g_dbus_connection_get_unique_name(connection_);
        if (!sender) return;
        state_ = std::make_shared<PortalSelectionState>(sender);
        subscription_ = g_dbus_connection_signal_subscribe(
            connection_, "org.freedesktop.portal.Desktop",
            "org.freedesktop.portal.Request", "Response", nullptr, nullptr,
            G_DBUS_SIGNAL_FLAGS_NO_MATCH_RULE, response, new State(state_), destroyState);
        filter_ = g_dbus_connection_add_filter(connection_, observe, new State(state_), destroyState);
    }
    ~PortalSelection() {
        if (!connection_) return;
        if (filter_) g_dbus_connection_remove_filter(connection_, filter_);
        if (subscription_) g_dbus_connection_signal_unsubscribe(connection_, subscription_);
        g_object_unref(connection_);
    }
    PortalSelection(const PortalSelection&) = delete;
    PortalSelection& operator=(const PortalSelection&) = delete;
    Result result() const { return state_ ? state_->result() : Result::Waiting; }
private:
    static void destroyState(gpointer data) { delete static_cast<State*>(data); }
    static void response(GDBusConnection*, const gchar*, const gchar* path,
                         const gchar*, const gchar*, GVariant* body, gpointer data) {
        if (!path || !g_variant_is_of_type(body, G_VARIANT_TYPE("(ua{sv})"))) return;
        guint32 code = 0;
        g_variant_get_child(body, 0, "u", &code);
        try { (*static_cast<State*>(data))->response(path, code); }
        catch (...) {} // Never unwind through GLib.
    }
    static GDBusMessage* observe(GDBusConnection*, GDBusMessage* message,
                                 gboolean incoming, gpointer data) {
        if (incoming || g_dbus_message_get_message_type(message) != G_DBUS_MESSAGE_TYPE_METHOD_CALL ||
            g_strcmp0(g_dbus_message_get_interface(message), "org.freedesktop.portal.ScreenCast") != 0 ||
            g_strcmp0(g_dbus_message_get_path(message), "/org/freedesktop/portal/desktop") != 0)
            return message;
        const char* member = g_dbus_message_get_member(message);
        GVariant* body = g_dbus_message_get_body(message);
        if (!member || !body) return message;
        const std::string_view method(member);
        const char* signature = method == "CreateSession" ? "(a{sv})" :
            method == "SelectSources" ? "(oa{sv})" :
            method == "Start" ? "(osa{sv})" : nullptr;
        if (!signature || !g_variant_is_of_type(body, G_VARIANT_TYPE(signature))) return message;

        using Variant = std::unique_ptr<GVariant, decltype(&g_variant_unref)>;
        Variant options(g_variant_get_child_value(body, g_variant_n_children(body) - 1), g_variant_unref);
        const char* token = nullptr;
        if (!g_variant_lookup(options.get(), "handle_token", "&s", &token) || !token) return message;
        const char* sessionToken = "";
        const char* session = "";
        if (method == "CreateSession") {
            if (!g_variant_lookup(options.get(), "session_handle_token", "&s", &sessionToken)) return message;
        } else {
            g_variant_get_child(body, 0, "&o", &session);
        }
        try { (*static_cast<State*>(data))->request(method, token, session, sessionToken); }
        catch (...) {} // The normal selection timeout is still available.
        return message; // Transfer the unchanged message back to GIO.
    }
    GDBusConnection* connection_ = nullptr;
    guint subscription_ = 0, filter_ = 0;
    State state_;
};
