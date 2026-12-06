package unknow.capes.mixin;

import net.minecraft.client.renderer.entity.player.AvatarRenderer;
import net.minecraft.client.renderer.entity.state.AvatarRenderState;
import net.minecraft.core.ClientAsset;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.Avatar;
import net.minecraft.world.entity.player.PlayerSkin;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import unknow.capes.UnknowCapes;
import unknow.capes.client.CapeTextures;

/**
 * The single point where the client decides which skin a player renders with:
 * {@code AvatarRenderer#extractRenderState} fills {@code AvatarRenderState.skin}
 * from {@code ClientAvatarEntity#getSkin()}. Cape and elytra both read that
 * field later ({@code CapeLayer}, {@code WingsLayer}), so one replacement here
 * covers both.
 *
 * require = 0: on a version whose names moved, the injection is skipped and the
 * game behaves as vanilla instead of failing.
 */
@Mixin(AvatarRenderer.class)
public abstract class AvatarRendererMixin {

    private static final String TARGET =
            "extractRenderState(Lnet/minecraft/world/entity/Avatar;"
                    + "Lnet/minecraft/client/renderer/entity/state/AvatarRenderState;F)V";

    @Inject(method = TARGET, at = @At("TAIL"), require = 0, expect = 0)
    private void unknowcapes$applyCape(Avatar avatar, AvatarRenderState state, float partialTick, CallbackInfo ci) {
        try {
            if (!UnknowCapes.config().enabled() || state == null) return;

            PlayerSkin skin = state.skin;
            if (skin == null) return;

            Identifier texture = CapeTextures.capeForAvatar(avatar);
            if (texture == null) return;

            // Do not fight another cape mod: a cape that does not come from
            // vanilla (or from us) is left exactly as it is.
            ClientAsset.Texture currentCape = skin.cape();
            if (currentCape != null) {
                Identifier currentId = currentCape.texturePath();
                boolean vanilla = currentId != null && "minecraft".equals(currentId.getNamespace());
                if (!vanilla && !CapeTextures.isOurTexture(currentId)) return;
                if (vanilla && !UnknowCapes.config().overrideOfficialCape()) return;
                if (CapeTextures.isOurTexture(currentId) && currentId.equals(texture)) return;
            }

            state.skin = new PlayerSkin(
                    skin.body(),
                    new ClientAsset.ResourceTexture(texture),
                    new ClientAsset.ResourceTexture(texture),
                    skin.model(),
                    skin.secure());
        } catch (Throwable ignored) {
            // Any problem at all: keep the vanilla skin.
        }
    }
}
