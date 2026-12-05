import React from 'react';
import { ActivityIndicator, Image, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Colors, withAlpha } from '@/constants/Colors';
import { getAuraImage } from '@/constants/AuraImages';

interface AuraSilhouetteProps {
  /** Animal name, only used to pick the image. Null while it loads. */
  animalName: string | null;
  style?: StyleProp<ViewStyle>;
}

const CORE = 160;
const RING_GAP = 16;
const INNER_RING = CORE + RING_GAP * 2;
const OUTER_RING = CORE + RING_GAP * 4;

/**
 * Same shape as an xlarge AuraAvatar, in neutral colors, with the animal as a
 * blurred one-color silhouette: the guest teaser, before the aura is revealed.
 */
export function AuraSilhouette({ animalName, style }: AuraSilhouetteProps) {
  const imageSource = getAuraImage(animalName);

  return (
    <View style={[styles.container, style]} accessibilityRole="image" accessibilityLabel="Your hidden aura">
      <View style={[styles.ring, styles.outerRing]} />
      <View style={[styles.ring, styles.innerRing]} />
      <View style={styles.core}>
        {imageSource ? (
          <Image source={imageSource} style={styles.image} resizeMode="contain" blurRadius={8} />
        ) : (
          <ActivityIndicator color={Colors.textSecondary} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: OUTER_RING,
    height: OUTER_RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    borderWidth: 1,
  },
  outerRing: {
    width: OUTER_RING,
    height: OUTER_RING,
    borderRadius: OUTER_RING / 2,
    borderColor: withAlpha(Colors.text, 0.12),
    backgroundColor: withAlpha(Colors.text, 0.03),
  },
  innerRing: {
    width: INNER_RING,
    height: INNER_RING,
    borderRadius: INNER_RING / 2,
    borderColor: withAlpha(Colors.text, 0.22),
    backgroundColor: withAlpha(Colors.text, 0.06),
  },
  core: {
    width: CORE,
    height: CORE,
    borderRadius: CORE / 2,
    padding: Math.round(CORE * 0.14),
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
    // One flat color = a silhouette (the images have transparent backgrounds).
    tintColor: withAlpha(Colors.text, 0.55),
  },
});
