package shimtest;

import arc.util.Log;
import mindustry.game.EventType;
import mindustry.gen.Sounds;
import mindustry.mod.Mod;

/** Realistic minimal Java mod: lifecycle hooks + event listener + arithmetic helper. */
public class ShimTestMod extends Mod{
    public int counter = 0;

    @Override
    public void init(){
        Log.info("ShimTest mod initialized");
        arc.Events.on(EventType.ClientLoadEvent.class, e -> {
            counter++;
            Log.info("client loaded, counter=" + counter);
        });
    }

    @Override
    public void loadContent(){
        Log.info("ShimTest loading content");
    }

    /** Pure-logic helper: the kind of method a minimal interpreter must run. */
    public static int tick(int base, int step){
        int total = base;
        for(int i = 0; i < 8; i++){
            total += step * i;
        }
        return total;
    }

    /** Block-place style callback: play sound + bump counter. */
    public void onPlace(){
        counter++;
        Log.info("placed " + counter);
        Sounds.click.play(1.0f);
    }
}
