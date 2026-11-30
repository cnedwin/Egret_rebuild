// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public final class ProjectHostServicesTest {
    private static void check(boolean value) { if (!value) throw new AssertionError(); }

    public static void main(String[] args) {
        ArrayDeque<Runnable> ui = new ArrayDeque<>();
        List<ProjectHostServices.Reply> pending = new ArrayList<>();
        List<Integer> events = new ArrayList<>();
        int[] canceled = {0};
        ProjectHostServices calls = new ProjectHostServices(Collections.singletonMap("sdk.test", (json, reply) -> {
            pending.add(reply);
            return () -> canceled[0]++;
        }), ui::add, (id, ok) -> events.add(ok ? id : -id), error -> { throw new AssertionError(error); });

        check(!calls.start(1, "sdk.unknown", "{}"));
        check(calls.start(1, "sdk.test", "{}"));
        check(!calls.start(1, "sdk.test", "{}"));
        calls.cancel(1);
        ui.remove().run();
        check(pending.isEmpty());
        check(calls.start(2, "sdk.test", "[]"));
        ui.remove().run();
        pending.get(0).resolve("\"first\"");
        pending.get(0).reject("late");
        ui.remove().run();
        check(events.equals(Collections.singletonList(2)));
        check("\"first\"".equals(calls.take(2)));
        check(calls.take(2) == null);
        check(calls.start(3, "sdk.test", "null"));
        ui.remove().run();
        calls.close();
        pending.get(1).resolve("\"obsolete\"");
        while (!ui.isEmpty()) ui.remove().run();
        check(canceled[0] == 1 && calls.take(3) == null && events.size() == 1);
        check(!calls.start(4, "sdk.test", "null"));

        List<String> retired = new ArrayList<>();
        ProjectHostServices.Handler service = new ProjectHostServices.Handler() {
            public Runnable begin(String request, ProjectHostServices.Reply reply) {
                return () -> retired.add("cancel");
            }
            public void closeSession() { retired.add("close"); }
        };
        java.util.Map<String, ProjectHostServices.Handler> routes = new java.util.HashMap<>();
        routes.put("first", service);
        routes.put("second", service);
        ProjectHostServices shared = new ProjectHostServices(routes, ui::add, (id, ok) -> {},
                error -> { throw new AssertionError(error); });
        check(shared.start(1, "first", "{}"));
        ui.remove().run();
        shared.cancel(1);
        shared.close();
        shared.close();
        while (!ui.isEmpty()) ui.remove().run();
        check(retired.equals(java.util.Arrays.asList("cancel", "close")));

        int[] effects={0};
        ProjectHostServices ordered=new ProjectHostServices(Collections.singletonMap("reload",(json,reply)->{
            reply.resolveWhenTaken("true",()->effects[0]++);return null;
        }),ui::add,(id,ok)->{},error->{throw new AssertionError(error);});
        check(ordered.start(1,"reload","{}"));ui.remove().run();ui.remove().run();
        check(effects[0]==0&&ui.isEmpty()); // Delivery has occurred, but the VM has not taken the reply yet.
        check("true".equals(ordered.take(1)));check(effects[0]==0);ui.remove().run();check(effects[0]==1);
        check(ordered.start(2,"reload","{}"));ui.remove().run();ui.remove().run();ordered.cancel(2);
        check(ordered.take(2)==null&&effects[0]==1&&ui.isEmpty());ordered.close();

        List<Integer> binaryEvents=new ArrayList<>();
        ProjectHostServices binary=new ProjectHostServices(Collections.emptyMap(),ui::add,
            (id,ok)->binaryEvents.add(ok?id:-id),error->{throw new AssertionError(error);});
        byte[] frame=new byte[70000];frame[0]=76;
        check(binary.startLayer(1,frame,(packet,reply)->{
            check(packet==frame&&packet.length==70000&&packet[0]==76);reply.resolve("{\"epoch\":7}");return null;
        }));
        check(!binary.startLayer(1,frame,(packet,reply)->null));check(binaryEvents.isEmpty());
        ui.remove().run();ui.remove().run();check(binaryEvents.equals(Collections.singletonList(1)));
        check("{\"epoch\":7}".equals(binary.take(1)));check(binary.take(1)==null);
        check(!binary.startLayer(2,new byte[15],(packet,reply)->null));binary.close();
    }
}
