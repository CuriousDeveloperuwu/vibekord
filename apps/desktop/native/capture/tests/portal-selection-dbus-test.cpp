// SPDX-License-Identifier: GPL-2.0-or-later
#include "portal-selection.h"
#include <cassert>
#include <chrono>
#include <cstdlib>
#include <thread>

int main() {
    // The test is run inside a disposable D-Bus session, not the user's portal.
    auto* client = g_bus_get_sync(G_BUS_TYPE_SESSION, nullptr, nullptr);
    assert(client);
    auto* portal = g_dbus_connection_new_for_address_sync(
        std::getenv("DBUS_SESSION_BUS_ADDRESS"),
        static_cast<GDBusConnectionFlags>(G_DBUS_CONNECTION_FLAGS_AUTHENTICATION_CLIENT |
                                         G_DBUS_CONNECTION_FLAGS_MESSAGE_BUS_CONNECTION),
        nullptr, nullptr, nullptr);
    assert(portal);
    auto* own = g_dbus_connection_call_sync(
        portal, "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
        "RequestName", g_variant_new("(su)", "org.freedesktop.portal.Desktop", 0u),
        G_VARIANT_TYPE("(u)"), G_DBUS_CALL_FLAGS_NONE, 3000, nullptr, nullptr);
    assert(own);
    g_variant_unref(own);

    const std::string destination = g_dbus_connection_get_unique_name(client);
    std::string sender = destination.substr(1);
    std::replace(sender.begin(), sender.end(), '.', '_');
    const std::string request = "/org/freedesktop/portal/desktop/request/" + sender + "/";
    const std::string session = "/org/freedesktop/portal/desktop/session/" + sender + "/obs1";
    auto pump = [] {
        for (int i = 0; i < 30; ++i) {
            while (g_main_context_iteration(nullptr, false)) {}
            std::this_thread::sleep_for(std::chrono::milliseconds(10));
        }
    };
    auto signal = [&](const std::string& path, unsigned result, const std::string& properties = "{}") {
        auto* body = g_variant_parse(G_VARIANT_TYPE("(ua{sv})"),
            ("(" + std::to_string(result) + ", " + properties + ")").c_str(), nullptr, nullptr, nullptr);
        assert(body);
        assert(g_dbus_connection_emit_signal(portal, destination.c_str(), path.c_str(),
            "org.freedesktop.portal.Request", "Response", body, nullptr));
        assert(g_dbus_connection_flush_sync(portal, nullptr, nullptr));
        pump();
    };
    auto send = [&](const char* method, const char* type, const std::string& arguments) {
        auto* msg = g_dbus_message_new_method_call(
            "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop",
            "org.freedesktop.portal.ScreenCast", method);
        auto* body = g_variant_parse(G_VARIANT_TYPE(type), arguments.c_str(), nullptr, nullptr, nullptr);
        assert(body);
        g_dbus_message_set_body(msg, body);
        assert(g_dbus_connection_send_message(client, msg, G_DBUS_SEND_MESSAGE_FLAGS_NONE, nullptr, nullptr));
        g_object_unref(msg);
        assert(g_dbus_connection_flush_sync(client, nullptr, nullptr));
        pump();
    };
    {
        PortalSelection selection;
        send("CreateSession", "(a{sv})",
             "({'handle_token': <'obs1'>, 'session_handle_token': <'obs1'>},)");
        signal(request + "obs1", 0);
        send("SelectSources", "(oa{sv})",
             "('" + session + "', {'handle_token': <'obs2'>})");
        signal(request + "obs2", 0);
        signal(request + "unrelated", 1);
        assert(selection.result() == PortalSelection::Result::Waiting);
        send("Start", "(osa{sv})",
             "('" + session + "', '', {'handle_token': <'obs3'>})");
        signal(request + "obs3", 1);
        assert(selection.result() == PortalSelection::Result::Cancelled);
    }
    {
        PortalSelection selection;
        send("CreateSession", "(a{sv})",
             "({'handle_token': <'obs4'>, 'session_handle_token': <'obs4'>},)");
        signal(request + "obs3", 1); // previous selection cannot cancel this one
        assert(selection.result() == PortalSelection::Result::Waiting);
        signal(request + "obs4", 2);
        assert(selection.result() == PortalSelection::Result::Failed);
    }
    {
        PortalSelection selection;
        const auto nextSession = "/org/freedesktop/portal/desktop/session/" + sender + "/obs5";
        send("CreateSession", "(a{sv})",
             "({'handle_token': <'obs5'>, 'session_handle_token': <'obs5'>},)");
        signal(request + "obs5", 0);
        send("Start", "(osa{sv})",
             "('" + nextSession + "', '', {'handle_token': <'obs6'>})");
        signal(request + "obs6", 0,
            "{'streams': <[(uint32 65, {'source_type': <uint32 2>})]>}");
        assert(selection.source() == PortalSelection::Source::Window);
        assert(selection.nodeId() == 65);
    }
    g_object_unref(portal);
    g_object_unref(client);
}
